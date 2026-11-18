const PDFDocument = require("pdfkit");

const cairoDateTime = (value) => value ? new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short", hour12: true,
  timeZone: "Africa/Cairo",
}).format(new Date(value)) : "Unavailable";

const termName = (term) => term ? `${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}` : "Unavailable";

const renderExtraHoursReceiptPdf = (receipt) => new Promise((resolve, reject) => {
  const document = new PDFDocument({ size: "A4", margin: 52, info: { Title: receipt.title } });
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  document.on("error", reject);
  document.on("end", () => resolve(Buffer.concat(chunks)));

  const ink = "#1e3156";
  const navy = "#152b57";
  const muted = "#66748e";
  const rule = "#dbe3f4";
  const field = (label, value) => {
    document.font("Helvetica-Bold").fontSize(9).fillColor(muted).text(label.toUpperCase());
    document.moveDown(0.22);
    document.font("Helvetica").fontSize(12).fillColor(ink).text(String(value ?? "Unavailable"));
    document.moveDown(0.82);
  };

  document.font("Helvetica-Bold").fontSize(10).fillColor(muted).text("UNIVERSITY SCHEDULE MANAGEMENT SYSTEM");
  document.moveDown(0.8);
  document.font("Helvetica-Bold").fontSize(23).fillColor(navy).text(receipt.title);
  document.moveDown(0.35);
  document.moveTo(52, document.y).lineTo(543, document.y).lineWidth(1).strokeColor(rule).stroke();
  document.moveDown(1.4);

  field("Student", receipt.student?.fullName);
  field("Student ID", receipt.student?.studentId);
  field("Extra-hours request", receipt.requestId);
  field("Academic term", termName(receipt.academicTerm));
  field(receipt.documentType === "PAYMENT_RECEIPT" ? "Amount paid" : "Amount due", `EGP ${Number(receipt.amount).toLocaleString("en-US")}`);

  if (receipt.documentType === "PAYMENT_RECEIPT") {
    field("Payment method", receipt.paymentMethod === "WALLET" ? "Wallet" : "Payment gateway");
    field("Transaction reference", receipt.transactionReference);
    field("Payment date", cairoDateTime(receipt.paidAt));
    if (receipt.settlementStatus === "REFUNDED") {
      document.font("Helvetica-Oblique").fontSize(10).fillColor(muted)
        .text("This receipt records the original payment. The current request status is Refunded.");
    }
  } else {
    field("Related installment", receipt.installment?.reference || "Pending installment creation");
    field("Installment due date", receipt.installment?.dueDate
      ? cairoDateTime(receipt.installment.dueDate)
      : "Assigned when the installment is created");
    field("Confirmation date", cairoDateTime(receipt.confirmedAt));
    field("Deferred charge status", receipt.deferredChargeStatus);
    document.font("Helvetica-Bold").fontSize(10).fillColor(navy)
      .text("This document confirms a deferred amount. It is not a paid receipt.");
  }

  document.moveDown(1.4);
  document.font("Helvetica").fontSize(8).fillColor(muted)
    .text(`Generated ${cairoDateTime(new Date())} (Cairo time)`);
  document.end();
});

module.exports = { renderExtraHoursReceiptPdf };
