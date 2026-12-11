import { resolveGrants, type GrantSource } from "@/lib/identity/resolve-grants";

// S1: read-only report of what a person has TODAY, from the saved
// staff_permissions row. It changes nothing and saves nothing.

const SOURCE_LABEL: Record<GrantSource, string> = {
  owner: "owner",
  "admin-role": "admin role",
  default: "always visible",
  tick: "ticked",
  legacy: "legacy setting",
  role: "role bundle",
};

interface EffectiveAccessProps {
  role?: string | null;
  grantedSections?: string[] | null;
  legacy?: Record<string, unknown> | null;
  canCreateSales?: boolean | null;
}

export default function EffectiveAccess({ role, grantedSections, legacy, canCreateSales }: EffectiveAccessProps) {
  const result = resolveGrants({ role, grantedSections, legacy, canCreateSales });

  if (role === "owner") {
    return (
      <div className="mb-4 rounded border border-border bg-muted/30 p-3 text-sm text-foreground/80">
        <p className="font-medium text-foreground">Effective access today (read-only)</p>
        <p className="mt-1 text-xs text-muted-foreground">Owner: full access to every section, Sales tool and action.</p>
      </div>
    );
  }

  const sections = result.features.filter((entry) => entry.feature.kind === "section" && entry.granted);
  const tools = result.features.filter((entry) => entry.feature.kind === "sales-tool" && entry.granted);
  const actions = result.features.filter((entry) => entry.feature.kind === "action" && entry.granted);
  const line = (entry: (typeof sections)[number]) =>
    `${entry.feature.label} (${entry.sources.map((source) => SOURCE_LABEL[source]).join(" + ")})`;

  return (
    <div className="mb-4 rounded border border-border bg-muted/30 p-3 text-sm text-foreground/80">
      <p className="font-medium text-foreground">Effective access today (read-only)</p>
      <p className="mt-1 text-xs text-muted-foreground">
        What this person can actually use right now, from the saved settings. Nothing here is editable.
      </p>
      <dl className="mt-2 space-y-2 text-xs">
        <div>
          <dt className="font-medium text-foreground">Sections</dt>
          <dd>{sections.map(line).join(", ") || "None"}</dd>
        </div>
        <div>
          <dt className="font-medium text-foreground">Sales tools</dt>
          <dd>{tools.map(line).join(", ") || "None"}</dd>
        </div>
        <div>
          <dt className="font-medium text-foreground">Actions the server allows</dt>
          <dd>{actions.map(line).join(", ") || "None"}</dd>
        </div>
        {result.mismatches.length > 0 && (
          <div>
            <dt className="font-medium text-foreground">Needs attention</dt>
            <dd>{result.mismatches.map((entry) => `${entry.label}: ${entry.reason}`).join(" ")}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
