import unittest
import duckdb


class DailyDataTests(unittest.TestCase):
    def setUp(self):
        self.db = duckdb.connect()
        self.addCleanup(self.db.close)
        self.db.execute("CREATE VIEW sales AS FROM 'data/processed/daily.parquet'")

    def test_complete_panel(self):
        self.assertEqual(self.db.execute("""
            SELECT count(*), count(distinct (item_id,sale_date)), count(distinct item_id),
                   count(distinct sale_date) FROM sales
        """).fetchone(), (388200, 388200, 200, 1941))

    def test_revenue(self):
        self.assertEqual(self.db.execute("""
            SELECT count(*) FROM sales WHERE units < 0 OR price <= 0
            OR (units > 0 AND price IS NULL) OR revenue IS DISTINCT FROM price * units
        """).fetchone()[0], 0)

    def test_chronological_split(self):
        self.assertEqual(self.db.execute("""
            SELECT max(sale_date) FILTER(split='train') < min(sale_date) FILTER(split='validation'),
                   max(sale_date) FILTER(split='validation') < min(sale_date) FILTER(split='test')
            FROM sales
        """).fetchone(), (True, True))
