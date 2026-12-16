import json
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from pricing import choose

app = FastAPI(title="PriceOpt")
data = json.loads(Path("reports/dashboard.json").read_text())
items = {p["item"]:p for p in data["products"]}


@app.get("/api/dashboard")
def dashboard():
    return data


@app.get("/api/simulate/{item}")
def simulate(item:str, cost:float=Query(ge=0,le=10000), stock:int=Query(ge=0,le=100000),
             objective:Literal["profit","revenue"]="revenue"):
    if item not in items:
        raise HTTPException(404,"Unknown item")
    p = items[item]
    best, reason = choose(p["curve"],p["current"],p["changes"],cost,stock,objective)
    return dict(price=best[0],reason=reason)


app.mount("/", StaticFiles(directory="dist", html=True))
