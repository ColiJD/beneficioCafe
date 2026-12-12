"use client";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";

// Una sola petición compartida por todos los componentes de la página (antes cada botón pedía la suya).
// shortcut: caché de 15 s por usuario; si cambian los permisos, tardan hasta 15 s en verse sin recargar.
let cache = { usuario: null, hasta: 0, promesa: null };

function pedirPermisos(usuario) {
  if (cache.usuario === usuario && Date.now() < cache.hasta) return cache.promesa;
  const promesa = fetch("/api/auth/permisos")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  cache = { usuario, hasta: Date.now() + 15_000, promesa };
  // un fallo no se guarda: el siguiente componente lo vuelve a intentar
  promesa.then((p) => p || (cache.hasta = 0));
  return promesa;
}

// Permisos efectivos del usuario en sesión (null mientras carga)
export default function usePermisos() {
  const { data, status } = useSession();
  const usuario = data?.user?.id ?? null;
  const [acc, setAcc] = useState(null);
  useEffect(() => {
    if (status !== "authenticated") return;
    let vivo = true;
    pedirPermisos(usuario).then((p) => vivo && setAcc(p));
    return () => {
      vivo = false;
    };
  }, [status, usuario]);
  return acc;
}
