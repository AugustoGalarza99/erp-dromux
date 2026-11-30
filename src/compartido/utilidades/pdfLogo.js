/*
 * Dibuja el logo de la empresa en un PDF, sin deformarlo, dentro de un recuadro de maxWidth por
 * maxHeight (mm). align: 'left' o 'center'. Devuelve false si no hay logo o la imagen no sirve.
 */
export function dibujarLogo(pdf, logo, { x, y, maxWidth, maxHeight, align = 'left' }) {
  const format = /^data:image\/(png|jpeg|webp);/i.exec(logo ?? '')?.[1]?.toUpperCase();
  if (!format) return false;
  try {
    const image = pdf.getImageProperties(logo);
    const ratio = Math.min(maxWidth / image.width, maxHeight / image.height);
    const width = image.width * ratio;
    const height = image.height * ratio;
    pdf.addImage(logo, format,
      align === 'center' ? x + (maxWidth - width) / 2 : x,
      y + (maxHeight - height) / 2, width, height);
    return true;
  } catch {
    return false;
  }
}
