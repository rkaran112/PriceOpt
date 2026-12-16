import duckdb

def build():
    db = duckdb.connect()
    q = db.execute
    q("SET threads=4")
    q("""
    CREATE TABLE calendar AS
    SELECT d, date::DATE AS sale_date, wm_yr_wk, weekday, event_name_1,
           event_type_1, event_name_2, event_type_2, snap_CA AS snap
    FROM read_csv('data/raw/calendar.csv');

    CREATE TABLE prices AS
    SELECT item_id, store_id, wm_yr_wk, sell_price::DECIMAL(10,2) AS price
    FROM read_csv('data/raw/sell_prices.csv') WHERE store_id='CA_1';

    CREATE TABLE sales AS
    SELECT * EXCLUDE(id, state_id)
    FROM read_csv('data/raw/sales_train_evaluation.csv')
    WHERE store_id='CA_1';
    """)
    days = len(db.table('sales').columns) - 4
    if days != 1941 or q("SELECT count(distinct item_id) FROM sales").fetchone()[0] != 3049:
        raise ValueError("Expected M5 evaluation data with 3049 items and 1941 days")
    q("""
    ALTER TABLE sales ADD PRIMARY KEY(item_id);
    ALTER TABLE prices ADD PRIMARY KEY(item_id,store_id,wm_yr_wk);
    ALTER TABLE calendar ADD PRIMARY KEY(d);
    CREATE TABLE daily AS
    WITH long_sales AS (
        UNPIVOT sales ON COLUMNS('^d_[0-9]+$') INTO NAME d VALUE units
    )
    SELECT *, CAST(substr(d,3) AS INTEGER) AS day_num, price * units AS revenue
    FROM long_sales JOIN calendar USING(d)
    LEFT JOIN prices USING(item_id,store_id,wm_yr_wk);
    """)
    n, bad, missing = q("""
        SELECT count(*), count(*) FILTER (WHERE units<0 OR price<=0
            OR (price IS NULL AND units>0) OR sale_date IS NULL),
            count(*) FILTER (WHERE price IS NULL) FROM daily
    """).fetchone()
    if n != days * 3049 or bad:
        raise ValueError(f"Unexpected daily data: {n} rows, {bad} invalid")
    q("""
    CREATE TABLE candidates AS
    SELECT item_id, cat_id, sum(units) AS train_units, count(*) AS priced_days,
           count(distinct price) AS price_levels, min(price) AS low, max(price) AS high
    FROM daily WHERE day_num<=1358 AND price IS NOT NULL
    GROUP BY item_id, cat_id HAVING price_levels>=3 AND priced_days>=365 AND train_units>=365
    ORDER BY train_units DESC, item_id;

    CREATE TABLE cohort AS
    SELECT *, CASE WHEN day_num<=1358 THEN 'train' WHEN day_num<=1649 THEN 'validation'
                   ELSE 'test' END AS split
    FROM daily WHERE item_id IN (SELECT item_id FROM candidates ORDER BY train_units DESC,item_id LIMIT 200)
    ORDER BY item_id,day_num;
    COPY cohort TO 'data/processed/daily.parquet' (FORMAT PARQUET, COMPRESSION ZSTD);
    COPY candidates TO 'reports/candidates.csv' (HEADER);
    COPY (SELECT strftime(sale_date,'%Y-%m') AS month, sum(units) AS units,
          sum(revenue) AS revenue_usd, count(price) AS priced_days
          FROM cohort WHERE split='train' GROUP BY month ORDER BY month)
          TO 'reports/monthly.csv' (HEADER);
    """)
    print(n, missing, q("SELECT count(*) FROM candidates").fetchone())
    print(q("""SELECT cat_id,count(distinct item_id),sum(units),sum(revenue),
        round(100*avg((units=0)::INT),2) FROM cohort WHERE split='train'
        AND price IS NOT NULL GROUP BY cat_id ORDER BY 3 DESC""").fetchall())

if __name__ == '__main__':
    build()
