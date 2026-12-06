"""Temporary: why does a route stop short of its goal? Prints the ways near each goal and the snaps."""
import sys, json
import numpy as np, osmium
from pipeline import osm as osm_mod
from pipeline.graph import Graph
from pipeline.geo import haversine

GOALS = [("Trenciansky hrad", 48.894614, 18.045065, 48.895331, 18.043575)]
pbf = sys.argv[1]
for name, la, lo, ela, elo in GOALS:
    print("==", name)
    box = (lo - 0.004, la - 0.003, lo + 0.004, la + 0.003)
    for w in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        if "highway" not in w.tags: continue
        try:
            pts = [(n.lat, n.lon) for n in w.nodes]
        except osmium.InvalidLocationError:
            continue
        d = min(haversine(a, b, la, lo) for a, b in pts)
        if d < 250:
            print(f"way/{w.id} d={d:.0f} n={len(pts)} {dict(w.tags)}")
boxes = [[17.9, 48.8, 18.2, 49.0]]
data = osm_mod.load(pbf, boxes)
g = Graph(data)
for name, la, lo, ela, elo in GOALS:
    for m in (50, 100, 115, 200, 300):
        n = g.snap(la, lo, m)
        print(m, n, None if n is None else (g.node_ids[n], round(float(haversine(g.lat[n], g.lon[n], la, lo)))))
    end = g.snap(ela, elo, 10)
    print("end node", end, end is not None and g.node_ids[end])
    n = g.snap(la, lo, 300)
    if end is not None and n is not None:
        dist, pred = g.costs_from(end, 5000)
        p = g.walk_from_source(pred, end, n) if np.isfinite(dist[n]) else None
        print("tail cost", dist[n], "len", None if not p else float(g.edge_len[g.edges(p)].sum()))
        print([(round(float(g.lat[i]),6), round(float(g.lon[i]),6)) for i in (p or [])])
