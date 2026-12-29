import { NextRequest, NextResponse } from "next/server";
import { createSupabaseUserClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/identity/authorization";
import { requireWizardAction, wizardActorAllows } from "@/lib/identity/action-cutover";
import { normalizeOptionalText, normalizeOptionalNumber } from "@/lib/sales/validation";

export const runtime = "nodejs";

const getAccessToken = (request: NextRequest): string => {
  const authorization = request.headers.get("authorization") || request.headers.get("Authorization");
  return (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
};

const CREDIT_POLICIES = ["cash_only", "limit_only", "days_only", "limit_and_days", "unrestricted"];

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const permission = await requireWizardAction(request, "customers.update", async () => await requireOwner(request));
    if (!permission.allowed || !permission.actor) {
      return NextResponse.json(
        { ok: false, error: permission.reason ?? "Forbidden" },
        { status: 403 }
      );
    }

    const organizationId = permission.actor.organizationId;
    const { id } = await params;
    const body = await request.json();
    const supabase = createSupabaseUserClient(getAccessToken(request));
    if (!permission.actor.isOwner) {
      const assigned = await supabase.rpc("may_read_assigned_customer", { p_organization_id: organizationId, p_customer_id: id });
      if (assigned.error) return NextResponse.json({ ok: false, error: "Customer assignments are unavailable." }, { status: 503 });
      if (assigned.data !== true) return NextResponse.json({ ok: false, error: "Customer not found." }, { status: 404 });
    }
    if (("assigned_salesman_id" in (body ?? {}) || "assigned_territory_id" in (body ?? {})) &&
        !await wizardActorAllows(request, permission.actor, "customers.assign", permission.actor.isOwner)) {
      return NextResponse.json({ ok: false, error: "Assignment access required." }, { status: 403 });
    }

    const customer_name = body?.customer_name !== undefined ? normalizeOptionalText(body.customer_name) : null;
    if (body?.customer_name !== undefined && !customer_name) {
      return NextResponse.json({ ok: false, error: "Customer name is required." }, { status: 400 });
    }
    if (customer_name && customer_name.length > 150) {
      return NextResponse.json(
        { ok: false, error: "Customer name must be 150 characters or fewer." },
        { status: 400 }
      );
    }

    const credit_limit = body?.credit_limit !== undefined ? normalizeOptionalNumber(body.credit_limit) : null;
    if (body?.credit_limit !== undefined && credit_limit !== null && credit_limit < 0) {
      return NextResponse.json({ ok: false, error: "Credit limit cannot be negative." }, { status: 400 });
    }

    const credit_days = body?.credit_days !== undefined ? normalizeOptionalNumber(body.credit_days) : null;
    if (body?.credit_days !== undefined && credit_days !== null && credit_days < 0) {
      return NextResponse.json({ ok: false, error: "Credit days cannot be negative." }, { status: 400 });
    }

    const credit_policy = body?.credit_policy !== undefined ? normalizeOptionalText(body.credit_policy) : null;
    if (credit_policy && !CREDIT_POLICIES.includes(credit_policy)) {
      return NextResponse.json(
        { ok: false, error: "Credit policy must be one of: cash_only, limit_only, days_only, limit_and_days, unrestricted." },
        { status: 400 }
      );
    }

    const VISIT_FREQUENCIES = ["daily", "weekly", "monthly", "none"];
    const PRIORITIES = ["high", "medium", "low"];

    const visit_frequency = normalizeOptionalText(body?.visit_frequency);
    if (visit_frequency && !VISIT_FREQUENCIES.includes(visit_frequency)) {
      return NextResponse.json(
        { ok: false, error: "Visit frequency must be one of: daily, weekly, monthly, none." },
        { status: 400 }
      );
    }
    const priority = normalizeOptionalText(body?.priority);
    if (priority && !PRIORITIES.includes(priority)) {
      return NextResponse.json(
        { ok: false, error: "Priority must be one of: high, medium, low." },
        { status: 400 }
      );
    }

    const latitude = normalizeOptionalNumber(body?.latitude);
    const longitude = normalizeOptionalNumber(body?.longitude);
    const hasLatitudeField = body?.latitude !== undefined;
    const hasLongitudeField = body?.longitude !== undefined;
    if (hasLatitudeField !== hasLongitudeField || ((hasLatitudeField || hasLongitudeField) && ((latitude === null) !== (longitude === null) || (latitude !== null && (latitude < -90 || latitude > 90 || longitude! < -180 || longitude! > 180))))) {
      return NextResponse.json({ ok: false, error: "Valid latitude and longitude must be provided together." }, { status: 400 });
    }

    if (body?.assigned_salesman_id) {
      const { data: employee } = await supabase.from("employees").select("id").eq("id", String(body.assigned_salesman_id)).eq("organization_id", organizationId).maybeSingle();
      if (!employee) return NextResponse.json({ ok: false, error: "Assigned employee does not belong to this organization." }, { status: 400 });
    }
    if (body?.assigned_territory_id) {
      const { data: territory } = await supabase.from("territories").select("id").eq("id", String(body.assigned_territory_id)).eq("organization_id", organizationId).maybeSingle();
      if (!territory) return NextResponse.json({ ok: false, error: "Assigned territory does not belong to this organization." }, { status: 400 });
    }

    // Slice S5 — last-write-wins guard (offline edit sync, UMAIR's
    // decision 5): the caller sends the edit time; when the server
    // copy is newer, the edit is refused as superseded instead of
    // silently overwriting it, and the sync engine parks it as a
    // customer-conflict issue. An owner Retry passes force: true —
    // the explicit decision that this copy wins. A call without
    // updated_at (the web edit form) updates exactly as before.
    const clientUpdatedAt = typeof body?.updated_at === "string" ? body.updated_at : null;
    const forceUpdate = body?.force === true;
    if (clientUpdatedAt && !forceUpdate) {
      const clientTime = Date.parse(clientUpdatedAt);
      if (Number.isFinite(clientTime)) {
        const { data: current } = await supabase
          .from("customers")
          .select("id, customer_name, is_active, updated_at")
          .eq("id", id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        const serverTime =
          current && typeof current.updated_at === "string" ? Date.parse(current.updated_at) : NaN;
        if (current && Number.isFinite(serverTime) && clientTime < serverTime) {
          return NextResponse.json({
            ok: true,
            customer: { id: current.id, customer_name: current.customer_name, is_active: current.is_active },
            superseded: true,
          });
        }
      }
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const optionalTextFields = [
      "shop_name", "organization_name", "contact_person", "phone", "whatsapp",
      "city", "area", "address", "shipping_address", "customer_type", "notes",
    ] as const;
    if (customer_name) updates.customer_name = customer_name;
    for (const field of optionalTextFields) {
      if (body?.[field] !== undefined) updates[field] = normalizeOptionalText(body[field]);
    }
    if (body?.credit_limit !== undefined) updates.credit_limit = credit_limit;
    if (body?.credit_days !== undefined) updates.credit_days = credit_days;
    if (body?.credit_policy !== undefined) updates.credit_policy = credit_policy ?? "cash_only";
    if (body?.allow_over_limit !== undefined) updates.allow_over_limit = body.allow_over_limit === true;
    if (body?.allow_overdue_sales !== undefined) updates.allow_overdue_sales = body.allow_overdue_sales === true;
    if (body?.preferred_payment_method !== undefined) {
      updates.preferred_payment_method = normalizeOptionalText(body.preferred_payment_method);
    }

    // Field-sales assignment columns — only touch them when the caller
    // explicitly provides a value, so unrelated customer edits (name, phone,
    // credit policy...) never wipe the assigned salesman / territory.
    if (body?.assigned_salesman_id !== undefined) {
      updates.assigned_salesman_id = body?.assigned_salesman_id ? String(body.assigned_salesman_id) : null;
    }
    if (body?.assigned_territory_id !== undefined) {
      updates.assigned_territory_id = body?.assigned_territory_id ? String(body.assigned_territory_id) : null;
    }
    if (visit_frequency !== null) {
      updates.visit_frequency = visit_frequency;
    }
    if (priority !== null) {
      updates.priority = priority;
    }
    if (body?.latitude !== undefined) {
      updates.latitude = latitude;
    }
    if (body?.longitude !== undefined) {
      updates.longitude = longitude;
    }

    const { data, error } = await supabase
      .from("customers")
      .update(updates)
      .eq("id", id)
      .eq("organization_id", organizationId)
      .select("id, customer_name, is_active")
      .single();

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, customer: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update customer";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

// Older desktop clients send DELETE with the same explicit status action.
// Neither endpoint removes a customer or touches financial rows.
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return PATCH(request, context);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const permission = await requireWizardAction(request, "customers.delete", async () => await requireOwner(request));
    if (!permission.allowed || !permission.actor) {
      return NextResponse.json(
        { ok: false, error: permission.reason ?? "Forbidden" },
        { status: 403 }
      );
    }

    const organizationId = permission.actor.organizationId;
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (body?.action !== "archive" && body?.action !== "restore") {
      return NextResponse.json({ ok: false, error: "Expected archive or restore." }, { status: 400 });
    }
    const restore = body.action === "restore";

    const supabase = createSupabaseUserClient(getAccessToken(request));
    if (!permission.actor.isOwner) {
      const assigned = await supabase.rpc("may_read_assigned_customer", { p_organization_id: organizationId, p_customer_id: id });
      if (assigned.error) return NextResponse.json({ ok: false, error: "Customer assignments are unavailable." }, { status: 503 });
      if (assigned.data !== true) return NextResponse.json({ ok: false, error: "Customer not found." }, { status: 404 });
    }
    const { data, error } = await supabase
      .from("customers")
      .update({ is_active: restore, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("organization_id", organizationId)
      .select("id, customer_name, is_active")
      .single();

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, customer: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to archive customer";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
