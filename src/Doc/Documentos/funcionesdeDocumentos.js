import { opcionActiva, OPCION_IMPRESORA_MATRICIAL } from "@/lib/empresa-cliente";
// utils/numeroALetras.js
export function numeroALetras(num, unidad = "Lempiras") {
  if (isNaN(num)) return "";

  const unidades = [
    "",
    "uno",
    "dos",
    "tres",
    "cuatro",
    "cinco",
    "seis",
    "siete",
    "ocho",
    "nueve",
    "diez",
    "once",
    "doce",
    "trece",
    "catorce",
    "quince",
    "dieciséis",
    "diecisiete",
    "dieciocho",
    "diecinueve",
  ];

  const decenas = [
    "",
    "diez",
    "veinte",
    "treinta",
    "cuarenta",
    "cincuenta",
    "sesenta",
    "setenta",
    "ochenta",
    "noventa",
  ];

  const centenas = [
    "",
    "cien",
    "doscientos",
    "trescientos",
    "cuatrocientos",
    "quinientos",
    "seiscientos",
    "setecientos",
    "ochocientos",
    "novecientos",
  ];

  function convertirMenor1000(n) {
    let texto = "";
    if (n === 0) return "";
    if (n < 20) {
      texto = unidades[n];
    } else if (n < 100) {
      texto = decenas[Math.floor(n / 10)];
      if (n % 10 !== 0) texto += ` y ${unidades[n % 10]}`;
    } else {
      texto = centenas[Math.floor(n / 100)];
      if (n % 100 > 0) {
        if (Math.floor(n / 100) === 1 && n % 100 === 0) {
          texto = "cien";
        } else {
          texto += ` ${convertirMenor1000(n % 100)}`;
        }
      }
    }
    return texto;
  }

  function convertirMiles(n) {
    if (n === 0) return "cero";
    if (n < 1000) return convertirMenor1000(n);

    if (n < 1000000) {
      const miles = Math.floor(n / 1000);
      const resto = n % 1000;
      let milesTexto = miles === 1 ? "mil" : `${convertirMenor1000(miles)} mil`;
      if (resto > 0) milesTexto += ` ${convertirMenor1000(resto)}`;
      return milesTexto;
    }

    const millones = Math.floor(n / 1000000);
    const resto = n % 1000000;
    let millonesTexto =
      millones === 1 ? "un millón" : `${convertirMenor1000(millones)} millones`;
    if (resto > 0) millonesTexto += ` ${convertirMiles(resto)}`;
    return millonesTexto;
  }

  const entero = Math.floor(num);
  const decimales = Math.round((num - entero) * 100);

  let resultado = `${convertirMiles(entero)} ${unidad}`;
  if (decimales > 0) {
    resultado += ` con ${decimales.toString().padStart(2, "0")}/100`;
  }

  return resultado.charAt(0).toUpperCase() + resultado.slice(1);
}

/** Limpia texto de emojis y caracteres extraños */
export function cleanText(text) {
  if (text === null || text === undefined) return "";
  const stringText = String(text);
  return stringText
    .replace(/[\p{Emoji_Presentation}\p{Emoji}\u200d]+/gu, "")
    .trim();
}

/** Convierte una imagen a blanco y negro con opacidad */
export async function processImageToGray(imgUrl, opacity = 0.15) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = imgUrl;
  await img.decode();

  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");

  ctx.drawImage(img, 0, 0);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < imageData.data.length; i += 4) {
    // const r = imageData.data[i];
    // const g = imageData.data[i + 1];
    // const b = imageData.data[i + 2];
    // const gray = 0.3 * r + 0.59 * g + 0.11 * b;
    // imageData.data[i] = gray;
    // imageData.data[i + 1] = gray;
    // imageData.data[i + 2] = gray;
    imageData.data[i + 3] = 255 * opacity; // opacidad
  }
  ctx.putImageData(imageData, 0, 0);

  return canvas.toDataURL("image/png");
}

/** Escala una imagen manteniendo proporciones dentro de un tamaño máximo */
export async function getLogoScaled(imgUrl, targetWidth, targetHeight) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = imgUrl;
  await img.decode();

  const aspectRatio = img.width / img.height;
  let width = targetWidth;
  let height = targetHeight;

  if (width / height > aspectRatio) {
    width = height * aspectRatio;
  } else {
    height = width / aspectRatio;
  }

  return { src: imgUrl, width, height };
}

// ¿La empresa imprime en matricial (forma continua 9.5 x 5.5 pulg)? Opción de Administración → Empresa.
export const matricial = (empresa) => opcionActiva(empresa.funciones, OPCION_IMPRESORA_MATRICIAL);

// Zona imprimible en la matricial (pt, sobre la hoja de 684 de ancho). El papel de forma continua tiene tiras con agujeros y la impresora empieza a imprimir
// un poco adentro: así el contenido no se corta a la derecha. Si el texto sale pegado o cortado, se ajusta aquí.
// Medido en pruebas impresas (prueba con la cola USB001 de esta PC): el texto salía a ~26 pt del borde izquierdo y a ~130 pt del derecho; la impresora llega como máximo
// a 576 pt desde donde empieza (~14 pt dentro del papel). Zona 81..573 pt = a ~95 pt de cada borde del papel y antes del límite de 576 pt.
// El contenido más ancho termina en ancho - 45 (la línea de LUGAR Y FECHA), por eso ancho = 573 + 45.
// Desplazamiento horizontal ajustable por equipo (mm, + = a la derecha): Administración → Empresa → Calibrar impresora. Se guarda en este navegador porque la impresora es de este equipo.
export const CLAVE_AJUSTE_MATRICIAL = "ajusteMatricialMm";
const ajusteMatricial = () => {
  try { return (Number(localStorage.getItem(CLAVE_AJUSTE_MATRICIAL)) || 0) * 2.835; } catch { return 0; }
};
// Cuánto se baja el encabezado y el cuerpo del recibo en la matricial: 12 pt (~4 mm) más lo que se ponga por equipo en Empresa (mm, + = más abajo).
// La firma y el pie no se mueven: van fijos al fondo de la hoja.
export const CLAVE_AJUSTE_VERTICAL = "ajusteMatricialVerticalMm";
export const bajarMatricial = () => {
  try { return Math.max(0, 12 + (Number(localStorage.getItem(CLAVE_AJUSTE_VERTICAL)) || 0) * 2.835); } catch { return 12; }
};
export const MATRICIAL = {
  get izquierda() { return 81 + ajusteMatricial(); },
  get ancho() { return 618 + ajusteMatricial(); },
};

// Logo en blanco y negro puro (sin grises ni transparencias) para la matricial: { src, width, height } con la altura dada en pt, o null si falla.
export async function logoBlancoNegro(url, alto) {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    const h = 480; // se rasteriza ~4 veces más grande que lo impreso: al reducirlo la impresora, los bordes salen limpios
    const w = Math.round((img.width / img.height) * h);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h);
    const n = w * h;
    const gris = new Uint8Array(n);
    const hist = new Array(256).fill(0);
    for (let i = 0; i < n; i++) {
      gris[i] = 0.3 * d.data[4 * i] + 0.59 * d.data[4 * i + 1] + 0.11 * d.data[4 * i + 2];
      hist[gris[i]]++;
    }
    // Umbral de Otsu: separa negro y blanco según el propio logo (un corte fijo perdía los trazos finos)
    let suma = 0;
    for (let k = 0; k < 256; k++) suma += k * hist[k];
    let sNeg = 0, wNeg = 0, mejor = 0, umbral = 128;
    for (let k = 0; k < 256; k++) {
      wNeg += hist[k];
      if (!wNeg) continue;
      const wBlanco = n - wNeg;
      if (!wBlanco) break;
      sNeg += k * hist[k];
      const dif = sNeg / wNeg - (suma - sNeg) / wBlanco;
      const v = wNeg * wBlanco * dif * dif;
      if (v > mejor) { mejor = v; umbral = k; }
    }
    for (let i = 0; i < n; i++) {
      const v = gris[i] < umbral ? 0 : 255;
      d.data[4 * i] = d.data[4 * i + 1] = d.data[4 * i + 2] = v;
      d.data[4 * i + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
    return { src: c.toDataURL("image/png"), width: (w / h) * alto, height: alto };
  } catch {
    return null;
  }
}

// Datos de la empresa (tabla empresa) para los encabezados y pies de los PDFs.
export { cargarEmpresa as getEmpresaPDF } from "@/lib/empresa-cliente";
