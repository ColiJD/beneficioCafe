"use client";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";

// Permisos efectivos del usuario en sesión (null mientras carga).
// Se guardan en memoria por usuario: al cambiar de pantalla se leen al instante (sin "Cargando…") y se vuelven a pedir
// en segundo plano si tienen más de 30 s. Varios componentes que piden a la vez comparten una sola petición.
// shortcut: un cambio de permisos de un rol tarda hasta 30 s en verse sin recargar; bajar el tiempo si hace falta.
const VIGENCIA_MS = 30_000;
let cache = { uid: null, val: null, at: 0, promesa: null };
const guardado = (uid) => (cache.uid === uid ? cache.val : null);

export default function usePermisos() {
  const { data, status } = useSession();
  const uid = data?.user?.id ?? null;
  const [acc, setAcc] = useState(() => guardado(uid));

  useEffect(() => {
    if (status !== "authenticated" || uid == null) return;
    const previo = guardado(uid);
    setAcc(previo);
    if (previo && Date.now() - cache.at < VIGENCIA_MS) return;
    if (cache.uid !== uid) cache = { uid, val: null, at: 0, promesa: null };
    cache.promesa ??= fetch("/api/auth/permisos")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((v) => {
        // Si los permisos no cambiaron se conserva el mismo objeto: varias pantallas lo usan como dependencia de efectos
        // y un objeto nuevo igual les haría volver a cargar sus datos sin necesidad.
        const igual = v && cache.val && JSON.stringify(v) === JSON.stringify(cache.val);
        cache = v ? { uid, val: igual ? cache.val : v, at: Date.now(), promesa: null } : { ...cache, promesa: null };
        return cache.val;
      });
    cache.promesa.then((v) => setAcc(v ?? previo));
  }, [status, uid]);

  return acc;
}
