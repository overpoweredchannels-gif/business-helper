"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import SalesmanLayout from "@/components/salesman/SalesmanLayout";
import { fetchStaffMe } from "@/lib/desktop/cloud-endpoint";
import { resolveBooksCurrency } from "@/lib/books/currency";
import { setActiveBooksCurrency, setActiveTimeZone } from "@/lib/tradeos/formatters";
import { parseTimeZone } from "@/lib/regional/settings";
import { Loader2 } from "lucide-react";
import { useRegional } from "@/components/regional/RegionalProvider";
import { employeeDisplayName, employeeSectionGrants, type EmployeeSectionPermissions } from "@/lib/identity/employee-card";
import { EmployeeBooksCurrency } from "@/components/salesman/EmployeeBooksCurrency";
import type { WorkspaceAccess } from "@/lib/identity/workspace-access";

interface MeResponse {
  ok: boolean;
  me?: {
    profile: any;
    employee: any;
    organization: { name?: string | null; working_hours?: any; regional_preferences?: unknown; books_currency?: unknown };
    permissions?: EmployeeSectionPermissions | null;
    workspaceAccess?: WorkspaceAccess;
    canUseCollections?: boolean;
  };
  error?: string;
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse["me"] | null>(null);
  const [loading, setLoading] = useState(true);
  const { t } = useRegional();

  useEffect(() => {
    // Retry the staff-profile fetch: the first attempt can race the session
    // being restored right after sign-in/navigation, and a single 401 here
    // permanently gates the staff member out with "An active employee
    // profile is required" even though the session is valid.
    (async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const res = await fetchStaffMe();
          const data: MeResponse = await res.json();
          if (data.ok && data.me) {
            // Resolve the org's books currency before children render
            // (they mount only after this gate lifts), so salesman pages
            // format books amounts with formatBooksMoney in the right
            // currency instead of any hardcoded one. The identity route
            // already returns books_currency + regional_preferences.
            setActiveBooksCurrency(
              resolveBooksCurrency(data.me.organization?.books_currency, data.me.organization?.regional_preferences),
            );
            setActiveTimeZone(
              parseTimeZone(
                (data.me.organization?.regional_preferences as Record<string, unknown> | null | undefined)?.timeZone,
              ),
            );
            setMe(data.me);
            return;
          }
        } catch {
          // fall through to the retry below
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    })().finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <p className="text-sm text-body">{t('salesman.gate.loading')}</p>
        </div>
      </div>
    );
  }

  if (!me?.employee || me.employee.status !== "active" || me.employee.is_active === false) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-card rounded-2xl border border-border p-8 text-center">
          <h1 className="font-heading font-bold text-xl text-foreground mb-2">{t('salesman.gate.noProfile')}</h1>
          <p className="text-sm text-body mb-6">
            {t('salesman.gate.noProfileHint')}
          </p>
          <button
            onClick={() => router.push("/?workspace=main")}
            className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary text-primary-foreground font-medium"
          >
            {t('salesman.gate.goMain')}
          </button>
        </div>
      </div>
    );
  }

  const name = employeeDisplayName(me.employee.full_name, me.profile?.display_name, me.profile?.full_name, me.profile?.login_id) ?? null;
  const currency = resolveBooksCurrency(me.organization?.books_currency, me.organization?.regional_preferences);

  return (
    <SalesmanLayout
      organizationName={me?.organization?.name}
      userName={name}
      grantedSections={me.workspaceAccess?.mode === "legacy" ? employeeSectionGrants(me.permissions ?? {}) : []}
      workspaceAccess={me.workspaceAccess}
      canUseCollections={me.canUseCollections}
    >
      <EmployeeBooksCurrency.Provider value={currency}>{children}</EmployeeBooksCurrency.Provider>
    </SalesmanLayout>
  );
}
