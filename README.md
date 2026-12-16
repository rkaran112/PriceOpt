# PriceOpt | Retail pricing and demand

[Live dashboard](https://priceopt-one.vercel.app/) · [Behind the project](https://priceopt-one.vercel.app/#behind-the-project) · [Price simulator](https://priceopt-one.vercel.app/#simulator)

The public demo runs in the browser using the saved demand curves. Build it with `npm ci` followed by `npm run demo` and serve the web-demo directory. The Docker version uses FastAPI for the same pricing rules.

A reproducible Walmart M5 replay for 200 products at CA_1. The dashboard uses a precomputed snapshot and reruns the constrained decision rule when you change cost, stock or objective. No live store changes occur.

![PriceOpt dashboard](reports/overview.png)

## Launch

With Docker Desktop running, use `docker compose up --build -d` and visit [PriceOpt](http://localhost:8026). The image includes the dashboard snapshot, so no training or CSV download is required. Stop with `docker compose down`.

Alternatively, with Python 3.13 and Node 22.17 or newer, run these commands from PriceOpt.

```powershell
python -m pip install -r requirements.txt
npm ci
npm run build
python -m uvicorn app:app --port 8026
```

Use one launch method at a time. [API documentation](http://localhost:8026/docs) includes the simulator. Open Products, select an item, switch between revenue and profit and change stock. The slider previews a trial price independently of the recommendation.

## Results

| Test model | WAPE | MAE (units) | RMSE |
|---|---:|---:|---:|
| 28-day seasonal | 73.47% | 4.13 | 7.47 |
| Linear regression | 63.09% | 3.55 | 5.90 |
| Original LightGBM | 60.88% | 3.42 | 5.78 |
| Updated LightGBM | 57.93% | 3.26 | 5.81 |

On the same 58,400 test product-days, WAPE fell by 2.95 percentage points versus the original model and 15.54 points versus seasonal. WAPE is total absolute error divided by total actual units. Daily bias moved from +0.09 to −0.61 units per item and RMSE rose slightly. This model favors absolute error over large-spike accuracy. The historical test period was previously inspected, so a fresh period would be needed for independent confirmation.

The training script compares squared error, Huber and three Fair loss scales on validation WAPE. Fair loss with scale 4 won at 58.96% versus the original 62.07%. New features include historical same-weekday sales, prior-year sales, zero-sales frequency, median demand, department and holiday effects. All demand windows end at least 28 days before the forecast date. The price constraint remains monotone.

Errors remain large, especially for low-volume items. Validation residuals grouped by forecast volume give 89.73% test coverage for nominal 90% intervals. Coverage applies to historical prices only.

Observed revenue for the 28 days was $68,764.92. Both projections fell below actual revenue. The baseline underestimated sales, so comparing the optimized forecast to recorded revenue cannot establish an effect.

Test WAPE was 53.40% for foods, 81.39% for hobbies and 52.45% for household. On the final day, 87 items received changes. Of the 200 items, 84 had fewer than three training price changes and 36 had only one supported price. These groups overlap.

During April 25 – May 22, 2016 the model estimated $57,542 at historical prices and $61,874 under the optimizer (+7.53%). The same model chooses and scores alternatives, which can overstate gains. No counterfactual sales were observed. A controlled pricing experiment would be needed before claiming business impact.

## Rebuild and test

After the data preparation below and npm run build, run in order.

```powershell
python train.py
python pricing.py
python -m unittest -v
```

Restart the API or rebuild Docker to load a refreshed snapshot.

- [Training](train.py) fits on training rows only. For day t, sales features end at t−28. Calendar and planned prices are assumed known. The fixed model is evaluated with rolling history in 28-day blocks. See [metrics](reports/metrics.json), [run history](reports/runs.jsonl) and the saved LightGBM model in reports/model.txt.
- [Item coefficients](reports/elasticity.csv) regress log(units + 0.5) on log price with calendar and trend controls. These approximate associations can reflect promotions, availability and selection bias. They are descriptive and separate from the monotone price feature. Sparse histories are suppressed.
- [Pricing](pricing.py) scores each cent within ±10% and training bounds, holding out-of-range prices. Default cost is 65% of the observed price, rounded to cents. The optimizer requires three historical changes, a 15% gross margin and more than 2% modeled improvement. A hold may still need margin review. Inventory caps modeled sales. The replay assumes unlimited inventory.
- Comparison policies use the nearest supported price to the starting price, a 5% discount, or a 5% increase when the lagged seven-day mean exceeds the 28-day mean and a 5% cut otherwise. Historical features stay fixed across scenarios. No substitution or future inventory effects are modeled.
- The forecast panel uses LightGBM native TreeSHAP contributions at the historical price on May 22. The 7-day view shows the last week of the 28-day replay. Single-price items have no alternative within the allowed range.

## Phase 1 data preparation
Phase 1 builds a daily panel for Walmart store CA_1 from the [M5 mirror](https://huggingface.co/datasets/kashif/M5/tree/main). The three input files are already in data/raw locally.

## Reproduce in PowerShell

Run from the project directory with Python 3.13. Skip the download loop if the CSVs are present.

```powershell
python -m pip install -r requirements.txt
New-Item -Force -ItemType Directory data/raw,data/processed,reports
foreach ($file in 'calendar.csv','sell_prices.csv','sales_train_evaluation.csv') {
    if (!(Test-Path "data/raw/$file")) {
        Invoke-WebRequest "https://huggingface.co/datasets/kashif/M5/resolve/main/$file" -OutFile "data/raw/$file"
    }
}
python phase1.py
```

## Data and selection

[phase1.py](phase1.py) reshapes daily sales, joins calendar dates by day ID and attaches weekly prices by store, item and Walmart week. Primary keys prevent duplicate joins. The build rejects missing sales rows, negative sales, nonpositive prices and sales without prices.

Across 3,049 items and 1,941 days, 1,129,842 of 5,918,109 observations lack a price. All have zero sales. A missing price may indicate an unavailable item. Keep these dates for calendar lags and exclude them from price modelling. Never replace a missing price with zero.

Training eligibility requires at least 365 priced days, 365 units sold and three distinct prices. Of [836 qualifying items](reports/candidates.csv), the 200 highest-volume items form the pilot. Item ID breaks ties.

The output in data/processed/daily.parquet contains one row per item per date, with units, USD price, estimated revenue (units times weekly price), calendar events and California SNAP indicator.

| Split | First day | Last day | Missing prices |
|---|---|---|---:|
| Training | 2011-01-29 | 2014-10-17 | 7,721 |
| Validation | 2014-10-18 | 2015-08-04 | 0 |
| Test | 2015-08-05 | 2016-05-22 | 0 |

## Training findings

| Category | Items | Units | Estimated revenue | Priced days with zero sales |
|---|---:|---:|---:|---:|
| Foods | 161 | 1,494,592 | $3,099,415.20 | 21.76% |
| Hobbies | 33 | 269,211 | $236,190.33 | 29.93% |
| Household | 6 | 19,956 | $74,157.84 | 19.82% |

Volume ranking favors food. Evaluate forecast errors separately by category before drawing store-wide conclusions. Hobbies have the highest zero-sales share, so avoid percentage errors that divide by individual daily sales.

[Monthly totals](reports/monthly.csv) cover training only. January 2011 and October 2014 are partial months. Compare units per priced item-day when coverage varies.



