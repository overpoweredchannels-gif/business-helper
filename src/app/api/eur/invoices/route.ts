import { NextResponse } from "next/server";

// Old desktop builds must not create separate EUR documents after a shift.
export function POST() {
  return NextResponse.json({ error: "Use workspace sales for all invoices." }, { status: 410 });
}

export function GET() {
  return POST();
}
