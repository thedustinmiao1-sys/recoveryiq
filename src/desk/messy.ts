/** Deliberately messy made-up exports, to try the cleanup on. Every shop, buyer, brand and number is invented. */
import type { ImportKind } from './importer';

export const MESSY: Record<ImportKind, string> = {
  sales: `Liquidation recap: all DCs,,,,,,,,,,,
Run 10/02/2026 6:41 AM,,,,,,,,,,,
,,,,,,,,,,,
Ref,Closed,Merch Div,How It Went,Who Took It,Pcs,Avg Cost,Hammer / Inv $,Comm,Frt Out,Dock Labor,Notes
LQ-2201,1/14/26,WMNS RTW,online auctn,Northpier Auctions,"1,450",16.20,"$4,100",10%,(410.00),580,
LQ-2202,1/22/26,Ladies dresses/tops,online auctn,NORTHPIER AUCTIONS,"1,180",$18.75,"$3,950",10%,(390.00),470,
LQ-2203,"Feb 3, 2026",Womens Apparel,jobber,Brightrack Off-Price,"2,100",15.40,9050.00,0,"(1,785.00)",420,
LQ-2204,2/11/26,Ftwr,e-bid,Lotwell Online,960,27.10,5700.00,10%,(360.00),385,
LQ-2205,2/19/26,SHOE DEPT,online auctn,Northpier Auctions,"1,240",24.60,"$6,650",10%,(445.00),495,2 pallets short
LQ-2206,2-Mar-26,Footwear - mens/wmns,OP buyer,Calloway Closeouts,"1,520",26.00,"$13,400",0,"(1,290.00)",305,
Subtotal,,,,,"8,450",,"$42,850.00",,,,
,,,,,,,,,,,
LQ-2207,3/9/26,Mens furn.,online auctn,Lotwell Online,"1,700",12.90,"$4,200",10%,(480.00),680,
LQ-2208,3/17/26,MENS SPTSWR,own outlets,Our outlet stores,880,17.50,"$6,300",0,(705.00),"1,055",
LQ-2209,3/28/26,Kidz,e-bid,Northpier Auctions,"2,300",8.10,"$3,350",10%,(590.00),920,
Ref,Closed,Merch Div,How It Went,Who Took It,Pcs,Avg Cost,Hammer / Inv $,Comm,Frt Out,Dock Labor,Notes
LQ-2210,4/6/26,HOME GDS,online auctn,Lotwell Online,"1,100",19.80,"$5,650",10%,(520.00),440,
LQ-2211,4/15/26,Bed & Bath,online auctn,Lotwell Online,"1,350",14.25,4980.00,10%,(555.00),540,
LQ-2212,4/15/26,H-BAGS,OP buyer,Brightrack Off-Price,640,31.00,"$7,250",0,(545.00),130,
LQ-2212,4/15/26,H-BAGS,OP buyer,Brightrack Off-Price,640,$31.00,"$7,250.00",0,(545.00),130,re-keyed
LQ-2213,4/29/26,Hndbags / sm leather,e-bid,Northpier Auctions,410,29.50,"$2,700",10%,(180.00),165,
LQ-2214,5/8/26,XMAS,given to charity,Goodharbor Charity,"1,900",6.40,$480,0,(650.00),380,carryover
LQ-2215,5/20/26,Trim-a-tree,online auctn,Lotwell Online,"1,600",7.10,"$1,390",10%,(600.00),640,
LQ-2216,6/4/26,Dept 47,online auctn,Northpier Auctions,720,13.00,1650.00,10%,(275.00),290,dept closed
LQ-2217,6/18/26,ASST DEPTS,online auctn,Lotwell Online,"3,100",14.80,"$5,900",10%,(890.00),"1,240",mixed pallets
LQ-2218,7/2/26,WMNS RTW,jobber,Calloway Closeouts,"1,980",16.90,9300.00,0,"(1,680.00)",395,
LQ-2219,7/16/26,Ftwr,e-bid,Lotwell Online,"1,010",25.75,"$5,500",10%,(380.00),405,
LQ-2220,7/30/26,HOME GDS,OP buyer,Brightrack Off-Price,"1,420",18.10,TBD,0,"(1,205.00)",285,waiting on invoice
LQ-2221,8/12/26,MENS SPTSWR,salvage sale,Lotwell Online,"1,250",?,"$3,100",10%,(430.00),500,cost not in system
Grand total,,,,,"29,810",,"$104,600.00",,,,
`,
  goods: `Aged inventory pull - DC 2 and DC 5,,,,,,,,,
,,,,,,,,,
Style #,Item Desc,Vend,Mdse Class,Cond Cd,Bldg,OH Qty,Tkt Retail,Landed,Vendor says no
88120,Linen wrap dress,Alder Row,WMNS RTW,A - unworn,DC 2,240,89.00,23.10,
88121,Satin blouse,Alder Row,WMNS RTW,A - unworn,DC 2,185,69.00,15.80,
88140,Quilted vest,Fenwick Lane,Ladies outerwear,B-grade,DC 5,130,98.00,26.40,
88155,Leather ankle boot,Corvane,Ftwr,A - unworn,DC 2,210,165.00,43.00,auction
88156,Canvas slip-on,Coastline Co.,Ftwr,cust return,DC 2,320,55.00,13.60,
88171,Leather satchel,Verrault,,A - unworn,DC 5,75,240.00,59.50,auction; off-price
88172,Crossbody bag,Studio Marrow,H-BAGS,A - unworn,DC 5,160,110.00,28.90,
88190,Slim chino,Hatch & Hem,Mens sptswr,A - unworn,DC 2,275,72.00,18.20,
88201,"Duvet set, queen",Coastline Co.,,A - unworn,DC 5,90,129.00,32.50,
88202,Stoneware dinner set,Coastline Co.,HOME GDS,chipped,DC 5,64,110.00,27.00,
88215,Fleece pullover,Hatch & Hem,Kidz,A - unworn,DC 2,410,34.00,9.10,
88230,Ornament set,Studio Marrow,XMAS,A - unworn,DC 5,380,28.00,6.80,
88231,Pre-lit garland,Studio Marrow,XMAS,B-grade,DC 5,,48.00,14.10,
88240,Gift assortment,Studio Marrow,Dept 47,A - unworn,DC 2,150,40.00,11.00,no discounters
Total on hand,,,,,,"2,689",,,
`,
};
