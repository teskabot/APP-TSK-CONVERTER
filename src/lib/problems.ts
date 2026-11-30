/** Los motivos llegan de engine/mod.rs (to_user_message). Acá se les suma cómo se arregla cada uno. */
const FIXES: { match: string; what?: string; fix: string }[] = [
  { match: "No se encontró el archivo", fix: "Fijate si lo moviste o si el disco sigue conectado, y tocá Reintentar." },
  { match: "Archivo dañado", fix: "Probá abrirlo en otro programa. Si no abre, buscá otra copia." },
  { match: "Archivo protegido", fix: "Revisá los permisos. Si tiene DRM, no se puede convertir." },
  { match: "Formato no compatible", fix: "Probá con otro formato de destino o con otra copia del archivo." },
  { match: "No tiene pista de audio", fix: "Es un video sin sonido: no hay audio para extraer." },
  { match: "Falta un componente de la app", what: "Falta un componente de la app", fix: "Reinstalá Conversor." },
  { match: "No se pudo escribir en la carpeta de destino", fix: "Revisá que la carpeta exista y tenga espacio y permisos, y tocá Reintentar." },
];

export function explain(reason: string) {
  const known = FIXES.find((f) => reason.startsWith(f.match));
  return {
    what: known?.what ?? reason,
    fix: known?.fix ?? "Probá con otro formato. Si sigue fallando, abrí el registro técnico.",
  };
}
