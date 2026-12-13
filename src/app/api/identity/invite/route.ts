import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json({ ok: false, error: "Use an invitation link from Employees." }, { status: 410 });
}

export function POST() {
  return NextResponse.json({ ok: false, error: "Use an invitation link from Employees." }, { status: 410 });
}
