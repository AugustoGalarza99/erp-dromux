import { money } from "../financeHelpers";
import { formatDate } from "./cashClosingUtils";

export const STATUS_LABELS = { open: "Abierto", closed: "Cerrado", annulled: "Anulado" };

const dateTime = (value) =>
  value ? new Date(value).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }) : "-";

// Hoja para imprimir y firmar. La librería de PDF se descarga recién al pedir el archivo.
export async function downloadClosingPdf({ closing, dealershipName }) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const left = 18;
  const right = 192;
  let y = 20;

  const room = (needed) => {
    if (y + needed > 280) {
      doc.addPage();
      y = 20;
    }
  };
  const text = (value, size = 11, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(String(value), right - left);
    room(lines.length * size * 0.5);
    doc.text(lines, left, y);
    y += lines.length * size * 0.5;
  };
  const row = (label, value, bold = false) => {
    room(7);
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(11);
    doc.text(label, left, y);
    doc.text(String(value), right, y, { align: "right" });
    doc.setDrawColor(225);
    doc.line(left, y + 2, right, y + 2);
    y += 7.5;
  };
  const amount = (value) => money(value, closing.currency);

  text(dealershipName || "Concesionario", 16, true);
  y += 1;
  text(`Cierre de caja: ${closing.entity?.name || "-"}`, 13, true);
  text(`Período: del ${formatDate(closing.period_from)} al ${formatDate(closing.period_to)}`);
  text(`Moneda: ${closing.currency === "USD" ? "Dólares" : "Pesos"}`);
  if (closing.status === "annulled") {
    y += 2;
    doc.setTextColor(185, 28, 28);
    text(`ANULADO el ${dateTime(closing.annulled_at)} por ${closing.annulled_by_name || "-"}. Motivo: ${closing.annul_reason || "-"}`, 12, true);
    doc.setTextColor(0);
  }
  y += 5;

  row("Al empezar había", amount(closing.start_balance));
  row("Entró", amount(closing.total_in));
  row("Salió", amount(closing.total_out));
  row("Debería haber", amount(closing.expected_balance));
  row("Se contó", amount(closing.counted_balance));
  const difference = Number(closing.difference);
  row(difference === 0 ? "Diferencia (caja justa)" : difference < 0 ? "Diferencia (falta)" : "Diferencia (sobra)", amount(Math.abs(difference)), true);
  row("Saldo del sistema al cerrar", amount(closing.balance_after));
  if (difference !== 0) row("Se corrigió el saldo", closing.adjusted ? "Sí" : "No");

  const bills = closing.count_detail?.mode === "bills" ? closing.count_detail.bills || [] : [];
  if (bills.length) {
    y += 5;
    text("Billetes contados", 12, true);
    y += 2;
    bills.forEach((bill) => row(`${amount(bill.value)} x ${bill.qty}`, amount(Number(bill.value) * Number(bill.qty))));
  }
  if (closing.difference_reason) {
    y += 5;
    text("Motivo de la diferencia", 12, true);
    text(closing.difference_reason);
  }
  if (closing.notes) {
    y += 5;
    text("Nota", 12, true);
    text(closing.notes);
  }

  y += 6;
  text(`Abrió: ${closing.opened_by_name || "-"} · ${dateTime(closing.opened_at)}`, 10);
  text(`Cerró: ${closing.closed_by_name || "-"} · ${dateTime(closing.closed_at)}`, 10);

  room(35);
  y += 26;
  doc.setDrawColor(0);
  doc.line(left, y, left + 70, y);
  doc.line(right - 70, y, right, y);
  doc.setFontSize(10);
  doc.text("Firma de quien cierra", left, y + 5);
  doc.text("Firma del responsable", right - 70, y + 5);

  const safeName = String(closing.entity?.name || "caja").replace(/[^\p{L}\p{N}]+/gu, "-");
  doc.save(`cierre-${safeName}-${closing.period_to}.pdf`);
}
