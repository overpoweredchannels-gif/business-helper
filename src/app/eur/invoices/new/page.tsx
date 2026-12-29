import { redirect } from "next/navigation";

// Legacy bookmarks open the workspace invoice flow.
export default function NewInvoicePage() {
  redirect("/#sales");
}
