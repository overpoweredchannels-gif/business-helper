import assert from "node:assert";
import { brandSummaries, categorySummaries, formatStockQty, stockState } from "../src/lib/inventory/cards";
const cats=[{id:"dairy",name:"Dairy",parent_category_id:null}];
const brands=[{id:"nestle",name:"Nestle"},{id:"other",name:"Other"}];
const products=[
 {id:"1",name:"Milk",brand_id:"nestle",category_id:"dairy",unit_type:"pcs",current_stock:2,reorder_level:5},
 {id:"2",name:"Yogurt",brand_id:"nestle",category_id:"dairy",unit_type:"pcs",current_stock:20,reorder_level:5},
 {id:"3",name:"Soap",brand_id:"other",category_id:null,unit_type:"pcs",current_stock:0,reorder_level:1},
] as never[];
assert.equal(stockState(products[0] as never),"low");
const c=categorySummaries(cats,brands,products as never);
assert.equal(c[0].brandCount,1); assert.equal(c[0].alerts,1); assert.equal(c[1].category.name,"No category");
const b=brandSummaries("dairy",brands,products as never);
assert.equal(b.length,1); assert.equal(b[0].brand.name,"Nestle"); assert.equal(b[0].products.length,2);
assert.equal(formatStockQty(228.44444444444446),"228.44");assert.equal(formatStockQty(0.555558),"0.56");assert.equal(formatStockQty(20),"20");
console.log("inventory-cards PASS");
