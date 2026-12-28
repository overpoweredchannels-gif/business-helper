import { createSupabaseService } from "@/lib/supabase/server";
import { Employee, EmployeeDesignation } from "@/lib/tradeos/types";
import { allPages } from "@/lib/supabase/all-pages";
import { selectWithColumnFallback } from "@/lib/supabase/select-with-column-fallback";

export type EmployeeInput = Partial<Employee>;

const EMPLOYEE_COLUMNS = `
  id, organization_id, profile_id, employee_id, full_name, phone, cnic, email,
  designation, department, joining_date, status, assigned_supervisor_id,
  assigned_territory_id, assigned_route_id, photo_url, emergency_contact,
  is_active, created_at, updated_at, login_id, invite_status, invite_expires_at
`;

export class EmployeeRepository {
  constructor(private readonly createClient = createSupabaseService) {}

  /** Server-only invitation lookup; general employee projections omit invite secrets. */
  async findForInvitation(id: string, organizationId: string): Promise<Employee | null> {
    const { data, error } = await this.createClient().from("employees")
      .select(`${EMPLOYEE_COLUMNS}, hidden_email`)
      .eq("id", id).eq("organization_id", organizationId).maybeSingle();
    if (error) throw error;
    return data as Employee | null;
  }

  async findByOrganization(organizationId: string, archived = false): Promise<Employee[]> {
    const supabase = createSupabaseService();
    const floor = EMPLOYEE_COLUMNS.split(",").map(column => column.trim()).filter(Boolean);
    const { data, error } = await selectWithColumnFallback<Employee[]>({
      columns: [...floor, "customer_assignment_mode"], floor,
      run: columns => allPages((from, to) => supabase.from("employees").select(columns.join(","))
        .eq("organization_id", organizationId)
        .filter("status", archived ? "eq" : "neq", "archived")
        .order("created_at", { ascending: false }).order("id").range(from, to)
        .overrideTypes<Employee[], { merge: false }>()),
    });

    if (error) {
      throw error;
    }

    return data ?? [];
  }

  async findById(id: string, organizationId?: string): Promise<Employee | null> {
    const supabase = createSupabaseService();
    let query = supabase.from("employees").select(EMPLOYEE_COLUMNS).eq("id", id);
    if (organizationId) {
      query = query.eq("organization_id", organizationId);
    }
    const { data, error } = await query.maybeSingle();

    if (error) {
      throw error;
    }

    return (data as Employee | null) ?? null;
  }

  async create(input: EmployeeInput): Promise<Employee> {
    const supabase = createSupabaseService();
    const { data, error } = await supabase
      .from("employees")
      .insert(input)
      .select(EMPLOYEE_COLUMNS)
      .single();

    if (error) {
      throw error;
    }

    return data as Employee;
  }

  async update(id: string, updates: EmployeeInput, organizationId?: string): Promise<Employee> {
    const supabase = createSupabaseService();
    let query = supabase
      .from("employees")
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq("id", id)
      .neq("status", "archived")
      .select(EMPLOYEE_COLUMNS);
    if (organizationId) {
      query = query.eq("organization_id", organizationId);
    }
    const { data, error } = await query.single();

    if (error) {
      throw error;
    }

    return data as Employee;
  }

  async remove(id: string, organizationId: string): Promise<void> {
    const { data, error } = await createSupabaseService().rpc("set_employee_card_status", {
      p_employee: id, p_org: organizationId, p_status: "archived",
    });
    if (error || !data) throw new Error("Employee could not be archived.");
  }
}

export const EMPLOYEE_DESIGNATIONS: EmployeeDesignation[] = [
  "salesman",
  "delivery_rider",
  "field_officer",
  "collection_officer",
  "supervisor",
  "manager",
  "owner",
];

export function isEmployeeDesignation(value: string): value is EmployeeDesignation {
  return (EMPLOYEE_DESIGNATIONS as string[]).includes(value);
}
