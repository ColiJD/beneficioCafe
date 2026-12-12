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

      // 1. Calculate what the balance SHOULD be (Theoretical)
      // Find LAST "Saldo Inicial" before today
      const lastSaldo = await prisma.caja_chica.findFirst({
        where: {
          fecha: { lt: startOfDay },
          tipo: "Saldo Inicial",
          estado: { not: "Anulado" },
        },
        orderBy: { fecha: "desc" },
      });

      let calculationStartDate = new Date("1970-01-01T00:00:00Z");
      let baseAmount = 0;

      if (lastSaldo) {
        // el saldo inicial de ese día son todos los saldos iniciales registrados en él (el automático y los manuales)
        calculationStartDate = inicioDelDia(lastSaldo.fecha);
        const delDia = await prisma.caja_chica.findMany({
          where: { tipo: "Saldo Inicial", estado: { not: "Anulado" }, fecha: { gte: calculationStartDate, lt: startOfDay } },
        });
        baseAmount = delDia.reduce((a, s) => a + parseFloat(s.monto), 0);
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
      const existingSaldo = await prisma.caja_chica.findFirst({
        where: {
          fecha: {
            gte: startOfDay,
            lt: endOfDay,
          },
          tipo: "Saldo Inicial",
          descripcion: { startsWith: "Saldo Inicial del Día" }, // solo el automático: un saldo manual no se sobrescribe
          estado: { not: "Anulado" },
        },
      });

      if (!existingSaldo) {
        // CREATE
        await prisma.caja_chica.create({
          data: {
            fecha: startOfDay,
            descripcion: "Saldo Inicial del Día (Automático)",
            monto: theoreticalBalance,
            tipo: "Saldo Inicial",
            usuarioId: session.user.id, // 🔹 Usar ID de sesión
            estado: "Activo",
          },
        });
      } else {
        // UPDATE if different (Re-Close / Smart Correction)
        const currentMonto = parseFloat(existingSaldo.monto);
        // Use small epsilon for float comparison safety
        if (Math.abs(currentMonto - theoreticalBalance) > 0.01) {
          await prisma.caja_chica.update({
            where: { id: existingSaldo.id },
            data: {
              monto: theoreticalBalance,
              descripcion: "Saldo Inicial del Día (Actualizado)",
              usuarioId: session.user.id, // 🔹 Actualizar quién corrigió
            },
          });
        }
      }

      // Proceed with standard filtering
      whereClause = {
        fecha: {
          gte: startOfDay,
          lt: endOfDay,
        },
      };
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
