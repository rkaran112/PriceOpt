import json
from pathlib import Path
import duckdb
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.linear_model import LinearRegression

OUT = Path("reports")
FEATURES = "lag28 mean7 mean28 mean84 volatility weekday month snap event base_price relative_price".split()


def dataset():
    return duckdb.sql("""
        WITH history AS (
          SELECT item_id, cat_id, day_num, sale_date, units, price::DOUBLE price, split,
            dayofweek(sale_date) weekday_num, month(sale_date) month_num, snap,
            (event_name_1 IS NOT NULL)::INT AS has_event,
            lag(units,28) OVER w lag28,
            avg(units) OVER (w ROWS BETWEEN 34 PRECEDING AND 28 PRECEDING) mean7,
            avg(units) OVER (w ROWS BETWEEN 55 PRECEDING AND 28 PRECEDING) mean28,
            avg(units) OVER (w ROWS BETWEEN 111 PRECEDING AND 28 PRECEDING) mean84,
            stddev_pop(units) OVER (w ROWS BETWEEN 55 PRECEDING AND 28 PRECEDING) volatility,
            avg(price) OVER (w ROWS BETWEEN 111 PRECEDING AND 28 PRECEDING) base_price
          FROM 'data/processed/daily.parquet'
          WINDOW w AS (PARTITION BY item_id ORDER BY day_num)
        )
        SELECT *, price/base_price AS relative_price FROM history
        WHERE day_num>=112 AND price IS NOT NULL AND base_price IS NOT NULL
        ORDER BY item_id, day_num
    """).df().rename(columns=dict(weekday_num="weekday", month_num="month", has_event="event"))


def metrics(y, pred):
    err = pred - np.asarray(y)
    return dict(wape=100*abs(err).sum()/sum(y), mae=abs(err).mean(),
                rmse=np.sqrt(np.mean(err**2)), bias=err.mean())


def train():
    data = dataset()
    tr, va, te = [data[data.split == s].copy() for s in ("train","validation","test")]
    params = dict(n_estimators=180, learning_rate=.045, num_leaves=24, min_child_samples=100,
                  n_jobs=4, verbosity=-1, random_state=42, monotone_constraints=[0]*10+[-1])
    model = LGBMRegressor(**params).fit(tr[FEATURES], tr.units)
    linear = LinearRegression().fit(tr[FEATURES], tr.units)
    scores = []
    for d in [va, te]:
        d["pred"] = model.predict(d[FEATURES]).clip(0)
        for name, pred in [("Seasonal", d.lag28.values), ("Linear", linear.predict(d[FEATURES]).clip(0)),
                           ("LightGBM", d.pred.values)]:
            scores.append(dict(model=name, split=d.split.iloc[0], **metrics(d.units, pred)))
    # Calibrate absolute residuals by predicted volume on validation data.
    bins = [1, 3, 6, 10, 20, 40]
    errors = abs(va.units - va.pred)
    widths = errors.groupby(np.digitize(va.pred, bins)).quantile(.9).to_dict()
    te["width"] = pd.Series(np.digitize(te.pred, bins),index=te.index).map(widths).fillna(errors.quantile(.9))
    te["covered"] = abs(te.units-te.pred)<=te.width
    model.booster_.save_model(str(OUT/"model.txt"))
    duckdb.from_df(te).write_parquet(str(OUT/"test.parquet"))
    stats = []
    for item, d in tr.groupby("item_id"):
        # Descriptive log-log association, controlling for trend, weekday and month.
        x = pd.get_dummies(d[["weekday","month"]].astype(str),drop_first=True,dtype=float)
        design = np.column_stack([np.ones(len(d)),np.log(d.price),d.day_num/365,d.snap,d.event,x])
        beta = np.linalg.lstsq(design,np.log(d.units+.5),rcond=None)[0][1]
        changes = int(d.price.diff().fillna(0).ne(0).sum())
        stats.append(dict(item=item,low=d.price.min(),high=d.price.max(),changes=changes,
                          elasticity=round(float(beta),3) if changes>=3 else None))
    pd.DataFrame(stats).to_csv(OUT/"elasticity.csv",index=False)
    report = dict(scores=scores, coverage=te.covered.mean()*100, features=FEATURES,
                  rows=[len(tr),len(va),len(te)], params=params,
                  categories={k:metrics(g.units,g.pred) for k,g in te.groupby("cat_id")},
                  windows=[metrics(g.units,g.pred) for _,g in te.groupby((te.day_num-1650)//28)])
    (OUT/"metrics.json").write_text(json.dumps(report,indent=2))
    with (OUT/"runs.jsonl").open("a") as log:
        log.write(json.dumps(dict(time=pd.Timestamp.now().isoformat(),**report))+"\n")
    print(pd.DataFrame(scores), report["coverage"])


if __name__ == "__main__":
    train()
