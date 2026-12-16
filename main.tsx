import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Area,
  Line,
  ComposedChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { ChartNoAxesCombined, Store, ArrowRight } from "lucide-react";
import "./style.css";

const money = (v: number) =>
  v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const num = (v: number) => v.toFixed(2);
const pages = ["Overview", "Products", "Simulator", "Forecast", "Performance", "Behind the project"];
const routes = ["overview","products","simulator","forecast","performance","behind-the-project"];
const currentPage = () => Math.max(0, routes.indexOf(location.hash.slice(1)));
const demo = (import.meta as any).env.VITE_STATIC === "true";

// Mirror pricing.choose for static hosting. Each point is a precomputed model prediction.
function simulate(p: any, cost: number, stock: number, goal: string) {
  if (cost < 0 || cost > 10000 || !Number.isInteger(stock) || stock < 0 || stock > 100000)
    return { reason: "Check input limits" };
  const value = ([price, units]: number[]) =>
    (price - (goal === "profit" ? cost : 0)) * Math.min(stock, units);
  const base = p.curve.find(([price]) => price === p.current);
  const valid = p.curve.filter(([price]) => price * .85 >= cost);
  const hold = (reason: string) => ({price: p.current, reason});
  if (p.changes < 3) return hold("Sparse price history");
  if (p.curve.length === 1) return hold("Outside training range");
  if (!valid.length) return hold("Review margin");
  const best = valid.reduce((a,b) => value(b) > value(a) ? b : a);
  return value(best) > Math.max(0, value(base) * 1.02)
    ? {price: best[0], reason: "Higher projected " + goal}
    : hold("Below 2% gain");
}
const colors = ["#087866", "#d46b32", "#615caa"];
function Chart({ rows, keys, x = "date", marker = null, band = false }: any) {
  return (
    <>
      <div className="legend">
        {keys.map((k, i) => (
          <span key={k} style={{ color: colors[i] }}>
            ● {k}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={275}>
        <ComposedChart data={rows} margin={{ top: 15, right: 18 }}>
          <CartesianGrid vertical={false} stroke="#e2e7e3" />
          <XAxis
            dataKey={x}
            tickFormatter={(v) => (x === "date" ? v.slice(5) : "$" + v)}
            minTickGap={24}
          />
          <YAxis width={52} domain={[0, "auto"]} />
          <Tooltip
            formatter={(v: any) => (Array.isArray(v) ? v.join(" – ") : num(+v))}
          />
          {band && (
            <Area
              dataKey="band"
              stroke="none"
              fill="#91d6c0"
              fillOpacity={0.4}
            />
          )}
          {keys.map((k, i) => (
            <Line
              key={k}
              dataKey={k}
              dot={false}
              strokeWidth={2.6}
              stroke={colors[i]}
              strokeDasharray={i === 1 ? "6 4" : undefined}
              isAnimationActive={false}
            />
          ))}
          {marker !== null && <ReferenceLine x={marker} stroke="#222" />}
        </ComposedChart>
      </ResponsiveContainer>
    </>
  );
}
function Stats({ values }: any) {
  return (
    <section className="stats">
      {Object.entries(values).map(([k, v]) => (
        <div key={k}>
          {k}
          <strong>{String(v)}</strong>
        </div>
      ))}
    </section>
  );
}
function Simulator({ p }: any) {
  const [cost, C] = useState(p.cost),
    [stock, S] = useState(1000),
    [goal, G] = useState("revenue");
  const [idx, I] = useState(p.curve.findIndex((r) => r[0] === p.current)),
    [result, R] = useState<any>(null);
  useEffect(() => {
    if (demo) {
      R(simulate(p, cost, stock, goal));
      return;
    }
    let active = true;
    R(null);
    fetch(
      "/api/simulate/" +
        p.item +
        "?cost=" +
        cost +
        "&stock=" +
        stock +
        "&objective=" +
        goal,
    )
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((v) => active && R(v))
      .catch(() => active && R({ reason: "Check input limits" }));
    return () => {
      active = false;
    };
  }, [cost, stock, goal, p]);
  const rows = p.curve.map(([price, q]) => ({
    price,
    demand: q,
    revenue: price * Math.min(stock, q),
    profit: (price - cost) * Math.min(stock, q),
  }));
  const a = rows[idx];
  return (
    <>
      <div className="grid">
        <section>
          <h2>Price response</h2>
          <label>
            Trial price · {money(a.price)}{" "}
            <input
              aria-label="Trial price"
              type="range"
              min="0"
              max={rows.length - 1}
              value={idx}
              onChange={(e) => I(+e.target.value)}
            />
          </label>
          <Chart
            rows={rows}
            keys={["revenue", "profit"]}
            x="price"
            marker={a.price}
          />
          <p>
            Daily USD at each supported price. Historical price{" "}
            {money(p.current)}.
          </p>
        </section>
        <section>
          <h2>Business assumptions</h2>
          <label>
            Optimize{" "}
            <select value={goal} onChange={(e) => G(e.target.value)}>
              <option>revenue</option>
              <option>profit</option>
            </select>
          </label>
          <label>
            Unit cost ($)
            <input
              type="number"
              min="0"
              max="10000"
              step=".01"
              value={cost}
              onChange={(e) => C(+e.target.value)}
            />
          </label>
          <label>
            Available stock
            <input
              type="number"
              min="0"
              max="100000"
              value={stock}
              onChange={(e) => S(+e.target.value)}
            />
          </label>
          <h3>
            {result?.price ? money(result.price) : "…"} · {result?.reason}
          </h3>
          <p>
            Default cost is 65% of historical price. Minimum margin 15%. Changes
            need a projected gain above 2%.
          </p>
        </section>
      </div>
      <Stats
        values={{
          "Demand (units)": num(a.demand),
          "Sales (units)": num(Math.min(stock, a.demand)),
          Revenue: money(a.revenue),
          Profit: money(a.profit),
        }}
      />
      <section>
        <h2>Demand by price · units</h2>
        <Chart rows={rows} keys={["demand"]} x="price" marker={a.price} />
      </section>
    </>
  );
}
function App({ data: d }: any) {
  const all = d.products.sort(
    (a, b) => b.projected - b.revenue - (a.projected - a.revenue),
  );
  const [page, P] = useState(currentPage),
    [p, A] = useState(all[0]),
    [query, Q] = useState(""),
    [cat, C] = useState("All"),
    [days, D] = useState(28);
  const m = d.metrics,
    t = d.strategies,
    filtered = all.filter(
      (a) =>
        (cat === "All" || a.category === cat) &&
        a.item.toLowerCase().includes(query.toLowerCase()),
    );
  useEffect(() => {
    const change = () => { P(currentPage()); window.scrollTo(0,0); };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const nav = (i: number) => {
    location.hash = routes[i];
    P(i);
    window.scrollTo(0, 0);
  };
  return (
    <>
      <header>
        <nav>
          <b>
            <ChartNoAxesCombined />
            PriceOpt
          </b>
          {pages.map((k, i) => (
            <button
              key={k}
              className={i === page ? "on" : ""}
              onClick={() => nav(i)}
            >
              {k}
            </button>
          ))}
          <span>
            <Store size={17} />
            CA_1
          </span>
        </nav>
      </header>
      <main>
        <div className="row">
          <h1>
            {
              [
                "Revenue overview",
                "Product pricing",
                "Price simulator",
                "Demand forecast",
                "Model performance",
                "Behind the project",
              ][page]
            }
          </h1>
          {page === 2 || page === 3 ? (
            <select
              aria-label="Product"
              value={p.item}
              onChange={(e) => A(all.find((a) => a.item === e.target.value))}
            >
              {all.map((a) => (
                <option key={a.item}>{a.item}</option>
              ))}
            </select>
          ) : (
            <span>Walmart M5 · 200 products</span>
          )}
        </div>
        <p>
          {page === 5 ? "R. Karan · A retail pricing case study" : page === 4
            ? "Test period · Aug 5, 2015 – May 22, 2016"
            : page === 0 || page === 3
              ? "Historical replay · Apr 25 – May 22, 2016"
              : "Daily simulation · May 22, 2016"}
        </p>
        {page === 0 && (
          <>
            <Stats
              values={{
                "Observed revenue": money(
                  d.daily.reduce((s, r) => s + r.actual, 0),
                ),
                "Modeled baseline": money(t.historical),
                "Optimized projection": money(t.optimized),
                "Simulated uplift":
                  "+" + num(100 * (t.optimized / t.historical - 1)) + "%",
              }}
            />
            <div className="grid">
              <section>
                <h2>Daily revenue · USD</h2>
                <Chart rows={d.daily} keys={["actual", "forecast"]} />
              </section>
              <section>
                <h2>Pricing strategies</h2>
                <p>Projected revenue over 28 days</p>
                {Object.keys(t)
                  .sort((a, b) => t[b] - t[a])
                  .map((k) => (
                    <div className="bar" key={k}>
                      <div className="row">
                        <span>{k}</span>
                        {money(t[k])}
                      </div>
                      <div
                        style={{
                          width:
                            (100 * t[k]) /
                              Math.max(...(Object.values(t) as number[])) +
                            "%",
                        }}
                      />
                    </div>
                  ))}
              </section>
            </div>
            <p>
              The same model selects and scores prices. Uplift is a scenario
              estimate, not a measured sales increase.
            </p>
          </>
        )}
        {page < 2 && (
          <section>
            <div className="row">
              <h2>
                {page
                  ? "Products (" + filtered.length + ")"
                  : "Largest projected gains · May 22"}
              </h2>
              {page === 0 ? (
                <button onClick={() => nav(1)}>All products →</button>
              ) : (
                <>
                  <input
                    placeholder="Search item ID"
                    value={query}
                    onChange={(e) => Q(e.target.value)}
                  />
                  <select
                    aria-label="Category"
                    value={cat}
                    onChange={(e) => C(e.target.value)}
                  >
                    {["All", "Foods", "Household", "Hobbies"].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </>
              )}
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Item",
                      "Current",
                      "Suggested",
                      "Demand",
                      "Elasticity¹",
                      "Daily gain",
                      "Reason",
                      "",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(page ? filtered : all.slice(0, 5)).map((a) => (
                    <tr key={a.item}>
                      <td>
                        <button
                          onClick={() => {
                            A(a);
                            nav(2);
                          }}
                        >
                          {a.item}
                        </button>
                      </td>
                      <td>{money(a.current)}</td>
                      <td>{money(a.recommended)}</td>
                      <td>{num(a.units)}</td>
                      <td>{a.elasticity ?? "—"}</td>
                      <td>{money(a.projected - a.revenue)}</td>
                      <td>{a.reason}</td>
                      <td>
                        <button
                          aria-label={"Forecast " + a.item}
                          onClick={() => {
                            A(a);
                            nav(3);
                          }}
                        >
                          <ArrowRight size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              ¹ Adjusted log-sales association. Sparse price histories show a
              dash. Select an item to simulate or use the arrow for its
              forecast.
            </p>
          </section>
        )}
        {page === 2 && <Simulator key={p.item} p={p} />}
        {page === 3 && (
          <>
            <section>
              <div className="row">
                <h2>Daily units</h2>
                <select
                  aria-label="Window"
                  value={days}
                  onChange={(e) => D(+e.target.value)}
                >
                  <option value="28">28 days</option>
                  <option value="7">7 days</option>
                </select>
              </div>
              <Chart
                rows={p.history.slice(-days)}
                keys={["actual", "forecast"]}
                band
              />
              <p>
                Shading shows the nominal 90% prediction interval calibrated on
                validation errors.
              </p>
            </section>
            <section>
              <h2>May 22 forecast drivers · SHAP units</h2>
              <p>
                Starting prediction {num(p.drivers.intercept)} units.
                Contributions add to the raw model prediction before clipping.
              </p>
              {Object.keys(p.drivers)
                .filter((k) => k !== "intercept")
                .sort((a, b) => Math.abs(p.drivers[b]) - Math.abs(p.drivers[a]))
                .map((k) => (
                  <div className="row driver" key={k}>
                    {k}
                    <b>
                      {p.drivers[k] > 0 ? "+" : ""}
                      {num(p.drivers[k])}
                    </b>
                  </div>
                ))}
            </section>
          </>
        )}
        {page === 4 && (
          <>
            <Stats
              values={{
                "Test WAPE": num(m.scores[5].wape) + "%",
                "Interval coverage": num(m.coverage) + "%",
                "Training rows": m.rows[0].toLocaleString(),
                "Test rows": m.rows[2].toLocaleString(),
              }}
            />
            <section className="scroll">
              <h2>Forecast comparison</h2>
              <table>
                <thead>
                  <tr>
                    {["Model", "Split", "WAPE", "MAE", "RMSE", "Bias"].map(
                      (k) => (
                        <th key={k}>{k}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {m.scores.map((r) => (
                    <tr key={r.model + r.split}>
                      <td>{r.model}</td>
                      <td>{r.split}</td>
                      <td>{num(r.wape)}%</td>
                      <td>{num(r.mae)}</td>
                      <td>{num(r.rmse)}</td>
                      <td>{num(r.bias)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section>
              <h2>Test WAPE by 28-day window (%)</h2>
              <Chart
                rows={m.windows.map((a, i) => ({
                  ...a,
                  date: "Week " + (i + 1),
                }))}
                keys={["wape"]}
              />
              <p>
                Final window contains 12 days. Seasonal baseline uses sales 28
                days earlier.
              </p>
            </section>
          </>
        )}
        {page === 5 && <article className="story">
          <section>
            <h2>When is a discount worth it?</h2>
            <p>Imagine a store selling 100 units at $4 each. A 5% discount brings the price to $3.80. Selling five extra units sounds good, but the store now earns $399. It takes at least 106 sales to beat the original $400.</p>
            <p>That question shaped PriceOpt. For each item, how many more units might sell at a different price, and would the change be worth making?</p>
            <button onClick={()=>nav(2)}>Try a price change →</button>
          </section>
          <section>
            <h2>Why start with one store?</h2>
            <p>Walmart’s M5 data pairs daily sales with weekly prices. I focused on 200 high-volume products at CA_1 to compare prices within one store. Only early sales informed the selection. Food accounts for 161 items, so the results say more about groceries than the entire store.</p>
            <h2>What improved the forecast?</h2>
            <p>The first benchmark repeated sales from four weeks earlier. It missed patterns like a consistently busy Saturday interrupted by one unusually quiet weekend. Averaging earlier Saturdays, adding yearly patterns and tracking zero-sales days gave the model more context.</p>
            <p>I compared five training settings on validation data. The selected model reduced test WAPE from 60.88% to {num(m.scores[5].wape)}%. WAPE divides total absolute error by total units sold. The model still underestimates demand by {num(-m.scores[5].bias)} units per item per day on average.</p>
            <button onClick={()=>nav(4)}>Compare the models →</button>
          </section>
          <section>
            <h2>Why keep a price unchanged?</h2>
            <p>A model can suggest a price even with little evidence. PriceOpt holds the current price when there are fewer than three historical changes. It considers prices within 10% of the current price and within training bounds, then checks margin and projected gain. Costs and inventory are editable assumptions.</p>
            <h2>What would prove the idea works?</h2>
            <p>The model projects {money(t.optimized)} under the suggested prices versus {money(t.historical)} at historical prices. Actual revenue was {money(d.daily.reduce((s,r)=>s+r.actual,0))}. Both estimates came in low. The store never tried the proposed prices in this replay, so we cannot claim a revenue increase.</p>
            <p>My next test would randomly assign comparable stores to current or suggested prices, then compare gross profit and stockouts over the same weeks.</p>
            <a href="https://github.com/rkaran112/PriceOpt">Explore the code and results on GitHub ↗</a>
          </section>
        </article>}
      </main>
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
fetch(demo ? "/dashboard.json" : "/api/dashboard")
  .then((r) => r.json())
  .then((data) => root.render(<App data={data} />))
  .catch(() => root.render("Store data unavailable. Reload to retry."));

