"use client";

// Owner attendance override panel, shown under the attendance calendar on
// the employee card (owner workspace only — the card route is owner-only).
// Mark the employee absent or on leave for a date or date range, or present
// with an explicit duty time range. Saving upserts attendance_records via
// PATCH /api/identity/employees/[id]/card { view: "attendance-override" }.

import { useState } from "react";
import { cloudFetch } from "@/lib/desktop/cloud-endpoint";
import { readApiResponse } from "@/lib/tradeos/safe-json";
import { control, input, primary } from "./CardControls";

type OverrideStatus = "present" | "absent" | "leave";

export function AttendanceOverride({
  employeeId,
  today,
  onSaved,
}: {
  employeeId: string;
  today: string;
  onSaved: () => void | Promise<void>;
}) {
  const [status, setStatus] = useState<OverrideStatus>("absent");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("16:00");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const invalid =
    !from || !to || to < from || to > today ||
    (status === "present" && (!startTime || !endTime || endTime <= startTime));

  const save = async () => {
    if (busy || invalid) return;
    setBusy(true);
    setFeedback(null);
    try {
      await readApiResponse(
        await cloudFetch(`/api/identity/employees/${encodeURIComponent(employeeId)}/card`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            view: "attendance-override",
            status,
            from,
            to,
            ...(status === "present" ? { startTime, endTime } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        }),
        "Could not save the attendance override.",
      );
      setFeedback({
        kind: "ok",
        text: `Marked ${status}${from === to ? ` on ${from}` : ` from ${from} to ${to}`}${status === "present" ? `, ${startTime}–${endTime}` : ""}.`,
      });
      setNote("");
      await onSaved();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error && err.message ? err.message : "Could not save the attendance override.",
      });
    } finally {
      setBusy(false);
    }
  };

  const label = "grid gap-1 text-sm font-medium text-foreground";
  return (
    <section aria-label="Owner attendance override" className="space-y-3 rounded-xl border border-border p-4">
      <div>
        <h3 className="font-semibold text-foreground">Correct attendance</h3>
        <p className="text-sm text-body">
          Mark this employee absent or on leave, or present with a duty time range. This replaces the
          recorded attendance for the chosen date{from !== to ? "s" : ""}.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Override status">
        {([
          ["present", "Present"],
          ["absent", "Absent"],
          ["leave", "Leave"],
        ] as [OverrideStatus, string][]).map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            onClick={() => setStatus(value)}
            className={status === value ? primary : control}
          >
            {text}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          From date
          <input type="date" className={input} value={from} max={today}
            onChange={(event) => { setFrom(event.target.value); if (to < event.target.value) setTo(event.target.value); }} />
        </label>
        <label className={label}>
          To date
          <input type="date" className={input} value={to} min={from} max={today}
            onChange={(event) => setTo(event.target.value)} />
        </label>
        {status === "present" && (
          <>
            <label className={label}>
              Duty start
              <input type="time" className={input} value={startTime}
                onChange={(event) => setStartTime(event.target.value)} />
            </label>
            <label className={label}>
              Duty end
              <input type="time" className={input} value={endTime} min={startTime}
                onChange={(event) => setEndTime(event.target.value)} />
            </label>
          </>
        )}
      </div>
      <label className={label}>
        Note (optional)
        <input type="text" className={input} value={note} maxLength={300}
          placeholder="e.g. Sick, informed on WhatsApp"
          onChange={(event) => setNote(event.target.value)} />
      </label>
      {feedback && (
        <p role={feedback.kind === "error" ? "alert" : "status"}
          className={`text-sm ${feedback.kind === "error" ? "text-destructive" : "text-success"}`}>
          {feedback.text}
        </p>
      )}
      <button type="button" className={primary} disabled={busy || invalid} onClick={() => void save()}>
        {busy ? "Saving…" : "Save attendance"}
      </button>
    </section>
  );
}
