type RecordExport = {
  employee: Record<string, unknown>;
  sections: Record<string, Array<Record<string, unknown>>>;
};

const profileLabels: Record<string, string> = {
  full_name: "Full name", employee_id: "Employee ID", designation: "Designation", status: "Status",
  phone: "Phone", cnic: "CNIC", email: "Email", department: "Department", joining_date: "Joining date",
  assigned_territory: "Territory", assigned_route: "Route", duty_hours: "Duty hours", emergency_contact: "Emergency contact",
};

function readable(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "object") return Object.entries(value).map(([key, text]) => `${key.replaceAll("_", " ")}: ${readable(text)}`).join(" · ");
  return String(value);
}

/** Browser-rendered text preserves names and Urdu glyphs in the downloaded PDF. */
export async function downloadEmployeeRecord(record: RecordExport) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const canvas = document.createElement("canvas");
  const width = 840;
  const height = 1188;
  canvas.width = width * 2;
  canvas.height = height * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PDF rendering is unavailable.");
  context.scale(2, 2);
  let y = 0;
  let page = 1;
  const ink = "#202124";
  const muted = "#51565d";
  const name = String(record.employee.full_name ?? "Employee");
  const initialize = () => {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.fillStyle = ink;
    context.font = "600 17px system-ui, sans-serif";
    context.fillText("Aankh · Employee record", 48, 50);
    context.fillStyle = muted;
    context.font = "13px system-ui, sans-serif";
    context.fillText(`Page ${page}`, 48, height - 35);
    y = 87;
  };
  const finishPage = () => pdf.addImage(canvas.toDataURL("image/jpeg", 0.91), "JPEG", 0, 0, 595.28, 841.89);
  const text = (value: string, size = 16, bold = false) => {
    context.font = `${bold ? "600 " : ""}${size}px system-ui, sans-serif`;
    const lines: string[] = [];
    let line = "";
    for (const word of value.split(/\s+/)) {
      if (line && context.measureText(`${line} ${word}`).width > width - 96) {
        lines.push(line);
        line = "";
      }
      for (const part of Array.from(word)) {
        if (line && context.measureText(line + part).width > width - 96) {
          lines.push(line);
          line = "";
        }
        line += part;
      }
      line += " ";
    }
    if (line) lines.push(line);
    for (const part of lines) {
      if (y > height - 75) {
        finishPage();
        pdf.addPage();
        page++;
        initialize();
      }
      context.font = `${bold ? "600 " : ""}${size}px system-ui, sans-serif`;
      context.fillStyle = bold ? ink : muted;
      context.fillText(part, 48, y);
      y += size + 8;
    }
  };
  initialize();
  text(name, 25, true);
  y += 8;
  for (const [key, label] of Object.entries(profileLabels)) text(`${label}: ${readable(record.employee[key])}`);
  for (const [section, rows] of Object.entries(record.sections)) {
    y += 15;
    text(`${section} (${rows.length})`, 20, true);
    for (const row of rows) {
      text(Object.entries(row).filter(([key]) => key !== "id").map(([key, value]) => `${key.replaceAll("_", " ")}: ${readable(value)}`).join("  ·  "));
    }
  }
  finishPage();
  pdf.save(`employee-${name.trim().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 80) || "record"}.pdf`);
}
