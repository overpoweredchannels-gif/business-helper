import type { ReactNode } from "react";
import { MapPin } from "lucide-react";
import { groupCustomersByArea, savedCustomerPin } from "@/lib/sales/employee-territory";

export function AssignedCustomerAreas<T extends {
  id: string; customer_name: string; shop_name?: string | null; area?: string | null; city?: string | null;
  latitude?: number | null; longitude?: number | null;
}>({ customers, noArea, actions }: { customers: T[]; noArea: string; actions?: (customer: T) => ReactNode }) {
  return <div className="space-y-4">{groupCustomersByArea(customers).map(({ name, customers: rows }) => (
    <section key={name ?? ""}>
      <h3 className="mb-2 text-sm font-medium text-foreground"><bdi>{name ?? noArea}</bdi></h3>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(customer => {
        const label = customer.shop_name || customer.customer_name;
        const pin = savedCustomerPin(customer.latitude, customer.longitude);
        return <li key={customer.id} className="space-y-1 rounded-xl border border-border p-3 text-sm">
          <div className="font-medium text-foreground"><bdi>{label}</bdi></div>
          {label !== customer.customer_name && <div className="text-xs text-body"><bdi>{customer.customer_name}</bdi></div>}
          {pin ? <a className="inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-primary focus-visible:ring-2 focus-visible:ring-ring" href={pin} target="_blank" rel="noreferrer" aria-label={`Open saved map pin for ${label}`}><MapPin className="size-4" aria-hidden /> Open saved pin</a>
            : <p className="text-xs text-body">No saved map pin</p>}
          {actions?.(customer)}
        </li>;
      })}</ul>
    </section>
  ))}</div>;
}
