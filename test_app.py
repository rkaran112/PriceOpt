import unittest
from fastapi.testclient import TestClient
from app import app, items, data
from pricing import choose


class PricingTests(unittest.TestCase):
    def test_forecast_selection(self):
        report = data["metrics"]
        scores = {(s["model"],s["split"]):s for s in report["scores"]}
        best = min(t["wape"] for t in report["validation_trials"].values())
        self.assertAlmostEqual(scores["LightGBM","validation"]["wape"], best)
        self.assertEqual(report["rows"][-1], 200*292)
        self.assertLess(scores["LightGBM","test"]["wape"],60.88495646)

    def test_guards(self):
        curve = [[1,10],[1.1,10]]
        for changes, cost, stock in [(2,.6,100),(4,1,100),(4,.6,0)]:
            self.assertEqual(choose(curve,1,changes,cost,stock,"profit")[0][0],1)
        self.assertEqual(choose(curve,1,4,.6,100,"profit")[0][0],1.1)

    def test_replay(self):
        self.assertEqual(len(items),200)
        for p in items.values():
            self.assertEqual(len(p["history"]),28)
            self.assertLessEqual(abs(p["recommended"]/p["current"]-1),.100001)
            self.assertGreaterEqual(p["projected"]+.00001,p["revenue"])
            self.assertAlmostEqual(max(0,sum(p["drivers"].values())),p["units"],places=5)
            q = [row[1] for row in p["curve"]]
            self.assertTrue(all(b<=a+1e-6 for a,b in zip(q,q[1:])))
        self.assertAlmostEqual(sum(d["forecast"] for d in data["daily"]),
                               data["strategies"]["historical"],delta=.15)

    def test_api(self):
        client = TestClient(app)
        self.assertEqual(client.get("/").status_code,200)
        self.assertEqual(len(client.get("/api/dashboard").json()["products"]),200)
        item = next(iter(items))
        url = "/api/simulate/"+item
        self.assertEqual(client.get(url+"?cost=1&stock=0").json()["price"],items[item]["current"])
        self.assertEqual(client.get(url+"?cost=-1&stock=10").status_code,422)
        self.assertEqual(client.get("/api/simulate/unknown?cost=1&stock=10").status_code,404)
