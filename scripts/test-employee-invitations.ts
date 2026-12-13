import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildInviteLink, buildWhatsAppUrl, generateInviteCode } from "../src/lib/identity/staff-invitation";
import { StaffOnboardingService } from "../src/lib/identity/services/staff-onboarding-service";

const org = "10000000-0000-4000-8000-000000000001";
const otherOrg = "10000000-0000-4000-8000-000000000002";
const owner = "20000000-0000-4000-8000-000000000001";
const otherOwner = "20000000-0000-4000-8000-000000000002";
const user = "20000000-0000-4000-8000-000000000003";
const employee = "30000000-0000-4000-8000-000000000001";
const oldEmployee = "30000000-0000-4000-8000-000000000002";
const claim = "40000000-0000-4000-8000-000000000001";
const anotherClaim = "40000000-0000-4000-8000-000000000002";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

async function verifyMigration() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.profiles (
        id uuid primary key, auth_user_id uuid, organization_id uuid, role text, email text, login_id text, is_active boolean
      );
      create table public.employees (
        id uuid primary key, organization_id uuid not null, profile_id uuid, full_name text, login_id text,
        hidden_email text, invite_code text unique, invite_status text default 'none',
        invite_expires_at timestamptz, status text default 'inactive', is_active boolean default false,
        updated_at timestamptz default now()
      );
      create table public.notifications (
        organization_id uuid, recipient_profile_id uuid, category text, title text, body text,
        entity_type text, entity_id text
      );
      grant all on all tables in schema public to authenticated, service_role;
      insert into public.profiles values
        ('${owner}','${owner}','${org}','owner','owner@example.test',null,true),
        ('${otherOwner}','${otherOwner}','${otherOrg}','owner','other@example.test',null,true),
        ('${user}','${user}','${org}','staff','staff@example.test','LOCAL01',false);
      insert into public.employees (id,organization_id,full_name) values ('${employee}','${org}','Test Employee');
      insert into public.employees (id,organization_id,full_name,invite_status,invite_code,invite_expires_at,status,is_active)
        values ('${oldEmployee}','${org}','Old Invite','pending','PLAINTEXT',now()+interval '72 hours','active',true);
    `);
    await db.exec(readFileSync("src/lib/migrations/20261213_employee_invitation_activation.sql", "utf8"));
    await db.exec(readFileSync("src/lib/migrations/20261213_employee_invitation_cutover.sql", "utf8"));
    const legacy = await db.query("select invite_status, invite_code, is_active from employees where id = $1", [oldEmployee]);
    assert.deepEqual(legacy.rows[0], { invite_status: "expired", invite_code: null, is_active: false });

    await db.exec("set role authenticated");
    await assert.rejects(db.query("select claim_employee_invite($1,$2,$3)", ["secret", org, claim]), { code: "42501" });
    await assert.rejects(db.query("update employees set invite_code='forged' where id=$1", [employee]), { code: "42501" });
    await db.exec("set role service_role");

    const initial = digest(generateInviteCode());
    const fresh = digest(generateInviteCode());
    assert.equal((await db.query<{ hours: number }>(`
      select round(extract(epoch from (link_employee_invite($1,$2,$3,$4,'LOCAL01','staff@example.test')-now())) / 3600)::int hours
    `, [employee, org, user, initial])).rows[0].hours, 24);
    await assert.rejects(db.query("update profiles set is_active = true where id = $1", [user]), { code: "42501" });
    assert.equal((await db.query<{ hours: number }>(`
      select round(extract(epoch from (rotate_employee_invite($1,$2,$3)-now())) / 3600)::int hours
    `, [employee, org, fresh])).rows[0].hours, 24);

    const reserve = (hash: string, orgId: string, claimId: string) =>
      db.query("select * from claim_employee_invite($1,$2,$3)", [hash, orgId, claimId]);
    assert.equal((await reserve(initial, org, claim)).rows.length, 0);
    assert.equal((await reserve(fresh, otherOrg, claim)).rows.length, 0);
    const reserved = await reserve(fresh, org, claim);
    assert.deepEqual(reserved.rows[0], {
      employee_id: employee, org_id: org, user_id: user, email: "staff@example.test", login_id: "LOCAL01",
    });
    assert.equal((await reserve(fresh, org, anotherClaim)).rows.length, 0);
    assert.deepEqual((await db.query("select rotate_employee_invite($1,$2,$3) expires", [employee, org, initial])).rows, [{ expires: null }]);

    const finish = (claimId: string) => db.query("select finish_employee_invite($1,$2,$3,true) accepted", [employee, org, claimId]);
    assert.deepEqual((await finish(anotherClaim)).rows, [{ accepted: false }]);

    await db.exec("reset role");
    await db.exec("alter table notifications add constraint fail_notice check (title <> 'Employee joined')");
    await assert.rejects(finish(claim), { code: "23514" });
    assert.deepEqual((await db.query("select is_active from profiles where id=$1", [user])).rows, [{ is_active: false }]);
    assert.deepEqual((await db.query("select invite_status from employees where id=$1", [employee])).rows, [{ invite_status: "pending" }]);
    await db.exec("alter table notifications drop constraint fail_notice");
    await db.exec("set role service_role");
    assert.deepEqual((await finish(claim)).rows, [{ accepted: true }]);
    assert.deepEqual((await finish(claim)).rows, [{ accepted: false }]);
    assert.equal((await reserve(fresh, org, anotherClaim)).rows.length, 0);
    assert.deepEqual((await db.query("select invite_code, status, is_active, invite_auth_pending from employees where id=$1", [employee])).rows,
      [{ invite_code: null, status: "active", is_active: true, invite_auth_pending: true }]);
    assert.deepEqual((await db.query("select recipient_profile_id, entity_id from notifications")).rows,
      [{ recipient_profile_id: owner, entity_id: employee }]);

    await db.query("update profiles set is_active=false where id=$1", [user]);
    await db.query(`
      update employees set invite_status='pending',status='inactive',is_active=false,
      invite_code=$1,invite_expires_at=now(),profile_id=$3,hidden_email='staff@example.test',login_id='LOCAL01'
      where id=$2`, [fresh, oldEmployee, user]);
    assert.equal((await reserve(fresh, org, claim)).rows.length, 0, "the cutoff is exclusive at 24h");
    await db.query("update employees set invite_expires_at=now()+interval '1 minute' where id=$1", [oldEmployee]);
    assert.equal((await reserve(fresh, org, claim)).rows.length, 1, "the same identity can claim a current link");
  } finally {
    await db.close();
  }
}

async function verifyRejectedServiceRequests() {
  let calls = 0;
  const code = generateInviteCode();
  const client = {
    rpc(name: string, args: { p_hash: string; p_org: string }) {
      calls++;
      assert.equal(name, "claim_employee_invite");
      assert.equal(args.p_hash, digest(code));
      assert.equal(args.p_org, otherOrg);
      return { maybeSingle: async () => ({ data: null, error: null }) };
    },
    auth: { admin: { updateUserById: () => assert.fail("Rejected invitation must not change Auth") } },
  } as unknown as SupabaseClient;
  const service = new StaffOnboardingService(() => client);
  assert.equal((await service.acceptInvite("OLD_CODE", "Sample123!", otherOrg)).ok, false);
  assert.equal(calls, 0);
  assert.equal((await service.acceptInvite(code, "Sample123!", otherOrg)).ok, false);
  assert.equal(calls, 1);
  const link = new URL(buildInviteLink("https://app.example.test", code, org));
  assert.equal(link.pathname, "/invite");
  assert.equal(link.searchParams.get("code"), code);
  assert.equal(link.searchParams.get("org"), org);
  const whatsapp = new URL(buildWhatsAppUrl("0300-1234567", `Join: ${link.href}`)!);
  assert.equal(whatsapp.origin + whatsapp.pathname, "https://wa.me/923001234567");
  assert.equal(whatsapp.searchParams.get("text"), `Join: ${link.href}`);
}

async function main() {
  await verifyRejectedServiceRequests();
  await verifyMigration();
  console.log("PASS employee invitation scope, replacement, 24h expiry, single-use activation, and transactional owner notification");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
