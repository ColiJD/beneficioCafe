import { unaSolaVez } from "@/lib/unaSolaVez";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, respuestaError } from "@/lib/inventarioMov";

// El día de caja empieza a las 6:00 UTC (medianoche en Honduras): devuelve el comienzo del día de caja que contiene a `f`.
const inicioDelDia = (f) => {
  const d = new Date(f.getTime() - 6 * 3600 * 1000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + 6 * 3600 * 1000);
};

export async function GET(req) {
  // 🔹 Validar roles
  const sessionOrResponse = await checkRole(req, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  const session = sessionOrResponse;

  try {
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date"); // YYYY-MM-DD

    let whereClause = {};

    if (dateParam) {
      // Logic for Balance Carry Over (Smart Update / Self-Healing)
      const startOfDay = new Date(`${dateParam}T06:00:00Z`);
      const endOfDay = new Date(startOfDay);
      endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);

      const delDia = { fecha: { gte: startOfDay, lt: endOfDay } };
      // solo el saldo automático y no anulado: un saldo manual no se sobrescribe
      const saldoAuto = { tipo: "Saldo Inicial", descripcion: { startsWith: "Saldo Inicial del Día" }, estado: { not: "Anulado" } };

      // Tres lecturas independientes a la vez: último saldo inicial anterior, el saldo de hoy (si existe) y la lista del día.
      // Lo normal (el saldo de hoy ya está bien) se resuelve con esta ronda y la de los movimientos.
      const [lastSaldo, existingSaldo, listaDelDia] = await Promise.all([
        prisma.caja_chica.findFirst({ where: { fecha: { lt: startOfDay }, tipo: "Saldo Inicial", estado: { not: "Anulado" } }, orderBy: { fecha: "desc" } }),
        prisma.caja_chica.findFirst({ where: { ...saldoAuto, ...delDia } }),
        prisma.caja_chica.findMany({ where: delDia, orderBy: { fecha: "desc" }, include: { users: { select: { userName: true } } } }),
      ]);

      // 1. Calculate what the balance SHOULD be (Theoretical)
      let calculationStartDate = new Date("1970-01-01T00:00:00Z");
      let baseAmount = 0;

      if (lastSaldo) {
        // el saldo inicial de ese día son todos los saldos iniciales registrados en él (el automático y los manuales)
        calculationStartDate = inicioDelDia(lastSaldo.fecha);
        const saldosDelDia = await prisma.caja_chica.findMany({
          where: { tipo: "Saldo Inicial", estado: { not: "Anulado" }, fecha: { gte: calculationStartDate, lt: startOfDay } },
        });
        baseAmount = saldosDelDia.reduce((a, s) => a + parseFloat(s.monto), 0);
      }

      const movementsObj = await prisma.caja_chica.findMany({
        where: {
          fecha: {
            gte: calculationStartDate,
            lt: startOfDay,
          },
          tipo: { not: "Saldo Inicial" },
          estado: { not: "Anulado" },
        },
      });

      const sumDiff = movementsObj.reduce((acc, curr) => {
        const m = parseFloat(curr.monto);
        if (curr.tipo === "Entrada") return acc + m;
        if (curr.tipo === "Salida") return acc - m;
        return acc;
      }, 0);

      const theoreticalBalance = baseAmount + sumDiff;

      // 2. Check if a record exists for today
      // Dos pedidos a la vez del mismo día (el cuadro del menú y la pantalla) veían "no hay saldo" y creaban dos.
      // Un candado por día (GET_LOCK, en la misma conexión de la transacción) los pone en fila; el segundo vuelve a mirar y ya lo encuentra.
      let corregido = false; // true si pasó por el candado: otro pedido pudo crear o corregir el saldo, así que la lista leída arriba ya no sirve
      const hace = (actual) => !actual || Math.abs(parseFloat(actual.monto) - theoreticalBalance) > 0.01;
      if (hace(existingSaldo)) {
        corregido = true;
        await prisma.$transaction(async (tx) => {
          const candado = `caja_chica_saldo_${dateParam}`;
          const [{ ok }] = await tx.$queryRaw`SELECT GET_LOCK(${candado}, 10) AS ok`;
          if (Number(ok) !== 1) throw new ErrorNegocio("Caja chica está ocupada calculando el saldo del día. Intente de nuevo.", 409);
          try {
            const actual = await tx.caja_chica.findFirst({ where: { ...saldoAuto, ...delDia } });
            if (!actual) {
              // CREATE
              await tx.caja_chica.create({
                data: {
                  fecha: startOfDay,
                  descripcion: "Saldo Inicial del Día (Automático)",
                  monto: theoreticalBalance,
                  tipo: "Saldo Inicial",
                  usuarioId: session.user.id, // 🔹 Usar ID de sesión
                  estado: "Activo",
                },
              });
            } else if (hace(actual)) {
              // UPDATE if different (Re-Close / Smart Correction); epsilon por seguridad con decimales
              await tx.caja_chica.update({
                where: { id: actual.id },
                data: {
                  monto: theoreticalBalance,
                  descripcion: "Saldo Inicial del Día (Actualizado)",
                  usuarioId: session.user.id, // 🔹 Actualizar quién corrigió
                },
              });
            }
          } finally {
            await tx.$queryRaw`SELECT RELEASE_LOCK(${candado})`;
          }
        });
      }

      // Si el saldo se creó o corrigió (o lo hizo otro pedido), la lista leída arriba quedó vieja: se vuelve a leer.
      if (!corregido) return NextResponse.json(listaDelDia);
      whereClause = delDia;
    }

    const movimientos = await prisma.caja_chica.findMany({
      where: whereClause,
      orderBy: {
        fecha: "desc",
      },
      include: {
        users: {
          select: { userName: true },
        },
      },
    });

    return NextResponse.json(movimientos);
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error fetching caja chica movements:", error);
    return NextResponse.json(
      { error: "Error fetching caja chica" },
      { status: 500 },
    );
  }
}

async function crearRegistro(request) {
  // 🔹 Validar roles
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  const session = sessionOrResponse;

  try {
    const data = await request.json();
    const descripcion = String(data.descripcion ?? "").trim();
    const monto = Number(data.monto);
    const { tipo } = data;

    if (!descripcion) throw new ErrorNegocio("Ingrese una descripción válida", 400);
    if (!Number.isFinite(monto) || monto <= 0) throw new ErrorNegocio("Ingrese un monto mayor a cero", 400);
    if (!["Entrada", "Salida", "Saldo Inicial"].includes(tipo)) throw new ErrorNegocio("Seleccione un tipo de movimiento válido", 400);

    const newMovement = await prisma.caja_chica.create({
      data: {
        descripcion,
        monto,
        tipo,
        usuarioId: session.user.id, // 🔹 Usar ID de sesión
      },
    });

    return NextResponse.json(newMovement);
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error creating caja chica movement:", error);
    return NextResponse.json(
      { error: "Error creating movement" },
      { status: 500 },
    );
  }
}

export const POST = unaSolaVez(crearRegistro);
