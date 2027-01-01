export type ExpenseRow = Record<string, any>;
export const INCOME_EXPENSE_TYPES = ["income", "sales income", "other income", "revenue", "profit"];
export const isVoidedExpense = (e: ExpenseRow) => Boolean(e.voided_at);
export const activeExpenses = (rows: ExpenseRow[]) => rows.filter(e => !isVoidedExpense(e));
export function filterExpenses(rows: ExpenseRow[], f: {search?:string; from?:string; to?:string; category?:string}) {
  const q=(f.search??"").trim().toLowerCase();
  return rows.filter(e=>{
    const date=String(e.expense_date??e.created_at??"").slice(0,10);
    if(f.from&&date<f.from)return false;
    if(f.to&&date>f.to)return false;
    if(f.category&&f.category!=="all"&&e.expense_type!==f.category)return false;
    if(q&&![e.expense_type,e.notes,e.supplier_name,e.customer_name].some(v=>String(v??"").toLowerCase().includes(q)))return false;
    return true;
  });
}
export function expenseTotals(rows: ExpenseRow[], month: string) {
  const active=activeExpenses(rows);
  const byCategory:Record<string,number>={};
  let filteredTotal=0, monthTotal=0;
  for(const e of active){const a=Number(e.amount)||0;filteredTotal+=a;byCategory[e.expense_type||"Other"]=(byCategory[e.expense_type||"Other"]||0)+a;if(String(e.expense_date??e.created_at??"").slice(0,7)===month)monthTotal+=a;}
  return {filteredTotal,monthTotal,byCategory};
}
export function findDuplicateExpense(rows:ExpenseRow[], candidate:ExpenseRow, excludeId?:string|null){
  return activeExpenses(rows).find(e=>e.id!==excludeId&&e.expense_type===candidate.expense_type&&Number(e.amount)===Number(candidate.amount)&&String(e.expense_date??"").slice(0,10)===String(candidate.expense_date??"").slice(0,10)&&(e.notes??null)===(candidate.notes??null)&&(e.payment_account_id??null)===(candidate.payment_account_id??null))??null;
}
export const isIncomeExpenseType=(type:string)=>INCOME_EXPENSE_TYPES.includes(type.trim().toLowerCase());
