"use client";
import { useEffect } from "react";

// Si la misma petición de escritura (POST/PUT/DELETE, misma URL y cuerpo) ya salió hace menos de 2 s,
// no se vuelve a enviar: el clic repetido recibe la misma respuesta. Evita registros duplicados por doble clic.
// shortcut: compara por URL+cuerpo en el navegador; no cubre dos pestañas ni reintentos tardíos (eso pediría una llave de idempotencia en el servidor).
const VENTANA_MS = 2000;

export default function EvitaDobleEnvio() {
  useEffect(() => {
    if (window.__fetchUnaVez) return;
    window.__fetchUnaVez = true;
    const original = window.fetch.bind(window);
    const recientes = new Map();

    window.fetch = (input, init) => {
      const metodo = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
      if (metodo === "GET" || typeof init?.body !== "string") return original(input, init);

      const llave = `${metodo} ${typeof input === "string" ? input : input?.url} ${init.body}`;
      const previa = recientes.get(llave);
      if (previa) return previa.then((r) => r.clone());

      const p = original(input, init);
      recientes.set(llave, p);
      const soltar = () => setTimeout(() => recientes.delete(llave), VENTANA_MS);
      p.then(soltar, () => recientes.delete(llave)); // si falló la red, se permite reintentar al instante
      return p.then((r) => r.clone());
    };
  }, []);
  return null;
}
