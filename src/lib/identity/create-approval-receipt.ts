export type CreateApprovalReceipt = { approvalRequestId: string; status: "pending_approval" };

export function isCreateApprovalReceipt(value: unknown): value is CreateApprovalReceipt {
  return typeof value === "object" && value !== null && "approvalRequestId" in value &&
    typeof value.approvalRequestId === "string" && "status" in value && value.status === "pending_approval";
}
