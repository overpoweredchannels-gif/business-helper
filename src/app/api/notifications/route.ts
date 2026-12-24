import { NextRequest, NextResponse } from "next/server";
import { createSupabaseUserClient } from "@/lib/supabase/server";
import { requireAuthenticatedOrg } from "@/lib/identity/authorization";

export const runtime = "nodejs";

const getAccessToken = (request: NextRequest): string => {
  const authorization = request.headers.get("authorization") || request.headers.get("Authorization");
  return (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
};

export async function GET(request: NextRequest) {
  const permission = await requireAuthenticatedOrg(request);
  if (!permission.ok) {
    return NextResponse.json(
      { ok: false, error: permission.error },
      { status: permission.status }
    );
  }

  const { searchParams } = new URL(request.url);
  const requested = Number(searchParams.get("limit") ?? 50);
  const limit = Number.isInteger(requested) ? Math.min(Math.max(1, requested), 200) : 50;
  const unreadOnly = searchParams.get("unread_only") === "true";

  const supabase = createSupabaseUserClient(getAccessToken(request));
  let query = supabase
    .from("notifications")
    .select(searchParams.get("view") === "activity" ? "id,title,body" : "id, recipient_profile_id, category, title, body, entity_type, entity_id, channel, is_read, read_at, created_at, payload")
    .eq("organization_id", permission.actor.organizationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (!permission.actor.isOwner) query = query.eq("recipient_profile_id", permission.actor.profileId);

  if (unreadOnly) {
    query = query.eq("is_read", false);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, notifications: data ?? [] });
}

export async function PATCH(request: NextRequest) {
  const permission = await requireAuthenticatedOrg(request);
  if (!permission.ok) {
    return NextResponse.json(
      { ok: false, error: permission.error },
      { status: permission.status }
    );
  }

  const body = await request.json().catch(() => ({}));
  const markAll = body?.action === "mark_all_read";

  const supabase = createSupabaseUserClient(getAccessToken(request));
  let query = supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("organization_id", permission.actor.organizationId);

  if (!permission.actor.isOwner) query = query.eq("recipient_profile_id", permission.actor.profileId);

  if (!markAll && body?.id) {
    query = query.eq("id", body.id);
  } else if (!markAll) {
    return NextResponse.json({ ok: false, error: "Notification id required." }, { status: 400 });
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const permission = await requireAuthenticatedOrg(request);
  if (!permission.ok) {
    return NextResponse.json(
      { ok: false, error: permission.error },
      { status: permission.status }
    );
  }

  const body = await request.json().catch(() => ({}));
  const clearAll = body?.action === "clear_all";

  const supabase = createSupabaseUserClient(getAccessToken(request));
  let query = supabase
    .from("notifications")
    .delete()
    .eq("organization_id", permission.actor.organizationId);

  if (!permission.actor.isOwner) query = query.eq("recipient_profile_id", permission.actor.profileId);

  if (!clearAll && body?.id) {
    query = query.eq("id", body.id);
  } else if (!clearAll) {
    return NextResponse.json({ ok: false, error: "Notification id required." }, { status: 400 });
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
