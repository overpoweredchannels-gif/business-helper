import assert from "node:assert/strict";
import { resolveEligibleCustomerIds, routeCustomersForAssignmentScope } from "../src/lib/sales/salesman-workspace-service";
import { pickerCustomersFromVisible, visibleCustomersForActor } from "../src/lib/sales/visible-customers";

const territories = new Map<string, string | null>([
  ["customer-a", "territory-1"],
  ["customer-b", "territory-1"],
  ["customer-c", "territory-2"],
]);

assert.deepEqual(
  resolveEligibleCustomerIds({
    assignedTerritoryId: "territory-1",
    directCustomerIds: ["customer-a"],
    routeCustomerIds: ["customer-b", "customer-c"],
    customerTerritoryById: territories,
  }).sort(),
  ["customer-a", "customer-b"],
  "direct and route customers in the employee territory should be eligible",
);

assert.deepEqual(
  resolveEligibleCustomerIds({
    assignedTerritoryId: null,
    directCustomerIds: ["customer-a"],
    routeCustomerIds: ["customer-c"],
    customerTerritoryById: territories,
  }).sort(),
  ["customer-a", "customer-c"],
  "without a territory, direct and route assignments should remain eligible",
);

assert.deepEqual(
  routeCustomersForAssignmentScope(["customer-a"], ["customer-a", "customer-b"]),
  [],
  "an explicit selected-customer subset should override the complete route scope",
);

assert.deepEqual(
  routeCustomersForAssignmentScope([], ["customer-a", "customer-b"]),
  ["customer-a", "customer-b"],
  "without an explicit subset, every customer stop on the assigned route should be eligible",
);

const scopedCustomers = [
  { id: "customer-a", assigned_salesman_id: "employee-1", assigned_territory_id: "territory-1" },
  { id: "customer-b", assigned_salesman_id: "employee-2", assigned_territory_id: "territory-1" },
  { id: "customer-c", assigned_salesman_id: null, assigned_territory_id: "territory-2" },
];

assert.deepEqual(
  visibleCustomersForActor({
    isOwner: true,
    employeeId: null,
    assignedTerritoryId: null,
    routeCustomerIds: [],
    customers: scopedCustomers,
  }).map((customer) => customer.id),
  ["customer-a", "customer-b", "customer-c"],
  "the owner should see every customer",
);

assert.deepEqual(
  visibleCustomersForActor({
    isOwner: false,
    employeeId: "employee-1",
    assignedTerritoryId: null,
    routeCustomerIds: ["customer-c"],
    customers: scopedCustomers,
  }).map((customer) => customer.id),
  ["customer-a"],
  "a non-owner with direct assignments should see only those customers",
);

assert.deepEqual(
  visibleCustomersForActor({
    isOwner: false,
    employeeId: "employee-3",
    assignedTerritoryId: null,
    routeCustomerIds: ["customer-b", "customer-c"],
    customers: scopedCustomers,
  }).map((customer) => customer.id),
  ["customer-b", "customer-c"],
  "without direct assignments, route stop customers should be visible",
);

assert.deepEqual(
  visibleCustomersForActor({
    isOwner: false,
    employeeId: "employee-3",
    assignedTerritoryId: "territory-1",
    routeCustomerIds: ["customer-b", "customer-c"],
    customers: scopedCustomers,
  }).map((customer) => customer.id),
  ["customer-b"],
  "an assigned territory should filter visible customers to that territory",
);

assert.deepEqual(
  visibleCustomersForActor({
    isOwner: false,
    employeeId: null,
    assignedTerritoryId: null,
    routeCustomerIds: [],
    customers: scopedCustomers,
  }),
  [],
  "a non-owner without an employee record should see no customers",
);

const pickerCustomers = [
  { id: "walk-in", customer_name: "Walk-in customer", assigned_salesman_id: null, assigned_territory_id: null, is_active: true },
  { id: "customer-a", customer_name: "Customer A", assigned_salesman_id: "employee-1", assigned_territory_id: null, is_active: true },
  { id: "customer-b", customer_name: "Customer B", assigned_salesman_id: "employee-2", assigned_territory_id: null, is_active: true },
  { id: "customer-d", customer_name: "Customer D", assigned_salesman_id: "employee-1", assigned_territory_id: null, is_active: false },
];

assert.deepEqual(
  pickerCustomersFromVisible({
    visibleCustomers: [pickerCustomers[1], pickerCustomers[3]],
    allCustomers: pickerCustomers,
    walkInCustomerName: "Walk-in customer",
  }).map((customer) => customer.id),
  ["walk-in", "customer-a"],
  "the POS picker should show Walk-in plus assigned active customers only",
);

assert.deepEqual(
  pickerCustomersFromVisible({
    visibleCustomers: pickerCustomers,
    allCustomers: pickerCustomers,
    walkInCustomerName: "Walk-in customer",
  }).map((customer) => customer.id),
  ["walk-in", "customer-a", "customer-b"],
  "the owner POS picker should keep every active customer in order",
);

console.log("salesman assignment scope OK");
