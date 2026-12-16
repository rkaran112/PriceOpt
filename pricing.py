import json
from pathlib import Path


ROOT = Path("reports")


def choose(curve, current, changes, cost, stock, objective):
    def value(row):
        price, demand = row
        return (price - (cost if objective == "profit" else 0))*min(stock,demand)

    base = next(row for row in curve if row[0] == current)
    valid = [r for r in curve if r[0]*.85 >= cost]
    best = max(valid,key=value,default=base)
    reason = "Below 2% gain"
    if changes < 3:
        reason = "Sparse price history"
    elif len(curve)==1:
        reason = "Outside training range"
    elif not valid:
        reason = "Review margin"
    elif value(best)>max(0,value(base)*1.02):
        return best, "Higher projected "+objective
    return base, reason


def prepare():
    import duckdb
    import lightgbm as lgb
    import numpy as np
    import pandas as pd
    meta = json.loads((ROOT/"metrics.json").read_text())
    model = lgb.Booster(model_file=str(ROOT/"model.txt"))
    hist = pd.read_csv(ROOT/"elasticity.csv").set_index("item")
    data = duckdb.sql("FROM 'reports/test.parquet' ORDER BY item_id, day_num").df()
    features = meta["features"]
    final = data[data.day_num>=1914].copy().reset_index(drop=True)
    # Score cent increments across the last 28 days in one batch.
    grids = []
    for r in final.itertuples():
        h = hist.loc[r.item_id]
        cents = round(r.price*100)
        lo = max(round(h.low*100),(90*cents+99)//100)
        hi = min(round(h.high*100),110*cents//100)
        grids.append(sorted(set(range(lo,hi+1)) | {cents}) if lo<=cents<=hi else [cents])
    x = final.loc[final.index.repeat(list(map(len,grids))),features].copy()
    prices = np.concatenate(grids)/100
    x["relative_price"] = prices/x.base_price
    demand = model.predict(x,num_threads=4).clip(0)
    curves = np.split(np.column_stack((prices,demand)),np.cumsum(list(map(len,grids)))[:-1])
    totals = dict(historical=0.,discount=0.,rule=0.,optimized=0.,fixed=0.)
    products = []
    last = final[final.day_num==1941]
    shap = model.predict(last[features],pred_contrib=True,num_threads=4)
    for pos,(item,g) in enumerate(final.groupby("item_id")):
        h = hist.loc[item]
        for r in g.itertuples():
            curve = curves[r.Index].tolist()
            cost = round(r.price*.65,2)
            best, reason = choose(curve,r.price,h.changes,cost,float("inf"),"revenue")
            for key,target in dict(historical=r.price,discount=r.price*.95,
                                   rule=r.price*(1.05 if r.mean7>r.mean28 else .95),
                                   fixed=g.price.iloc[0],optimized=best[0]).items():
                p,q = min(curve,key=lambda pair: abs(pair[0]-target))
                totals[key]+=p*q
        series = [dict(date=str(a.sale_date.date()),actual=a.units,forecast=round(a.pred,3),
                       band=[round(max(0,a.pred-a.width),2),round(a.pred+a.width,2)])
                  for a in g.itertuples()]
        products.append(dict(item=item,category=r.cat_id.title(),current=r.price,
            recommended=best[0],units=r.pred,revenue=r.price*r.pred,projected=best[0]*best[1],
            reason=reason,changes=int(h.changes),cost=cost,
            elasticity=None if pd.isna(h.elasticity) else h.elasticity,
            curve=curve,history=series,drivers=dict(zip(features+["intercept"],shap[pos].tolist()))))
    daily = final.groupby("sale_date").apply(lambda g:dict(date=str(g.name.date()),
            actual=round((g.units*g.price).sum(),2),forecast=round((g.pred*g.price).sum(),2)))
    result = dict(products=products,metrics=meta,strategies=totals,daily=daily.tolist())
    (ROOT/"dashboard.json").write_text(json.dumps(result,allow_nan=False))
    print(totals,sum(p["recommended"]!=p["current"] for p in products))


if __name__ == "__main__":
    prepare()

