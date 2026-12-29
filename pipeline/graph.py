"""Walking graph over OSM ways, shortest paths with scipy."""

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from .geo import LocalProjection, haversine
from .osm import FOOTPATHS, road_class

# cost multipliers: prefer marked trails, then footpaths, then roads
MARKED = 1.0
FOOTPATH = 1.25
ROAD = 1.6


def way_cost(w, costs=None):
    """Cost multiplier of walking a way. With no costs (or empty): the old rule, any marked way 1.0. With
    pipeline/config.yaml walk_cost (Peter 11 Dec 2026, routes on car roads): a road keeps its road cost even
    where a marked trail follows it, times `marked` (a discount, e.g. 0.8) when marked."""
    marked = bool(w.routes)
    if not costs:
        return MARKED if marked else FOOTPATH if w.highway in FOOTPATHS else ROAD
    cls = road_class(w)
    if cls is None:
        return costs.get("marked_path", MARKED) if marked else costs.get("path", FOOTPATH)
    f = costs.get(cls, ROAD)
    return f * costs.get("marked_road_factor", 1.0) if marked else f


# Kinds of way (pipeline/osm.py road_class) that are no more than a path: inside a park where walkers must keep to
# marked trails (pipeline/pathmaps.py MARKED_ONLY_PARKS), an unmarked one of these is off limits. Streets and car
# roads (a village or a hotel road inside the park) stay walkable. Same rule as the custom route maps (Network).
PATH_LIKE = {None, "track", "forest_road", "gravel", "paved", "closed"}


def off_limits(osm, keep_only):
    """Indexes of osm.ways that walkers may not use: unmarked paths and forest roads whose middle lies in keep_only
    (shapely geometry, lon/lat, from pathmaps.marked_only_areas). Report 48 B8, 24 Dec 2026: 8 TANAP routes left the
    marked trail high up (Hrubá kopa, Sivá kopa...), and ~150 lower ones walked unmarked forest roads."""
    if keep_only is None or not osm.ways:
        return set()
    import shapely

    cand = [i for i, w in enumerate(osm.ways) if not w.routes and w.highway != "pedestrian" and road_class(w) in PATH_LIKE]
    if not cand:
        return set()
    mid = np.array([(float(osm.ways[i].lons[len(osm.ways[i].lons) // 2]), float(osm.ways[i].lats[len(osm.ways[i].lats) // 2]))
                    for i in cand])
    inside = shapely.contains_xy(keep_only, mid[:, 0], mid[:, 1])
    return {i for i, ins in zip(cand, inside) if ins}


class Graph:
    def __init__(self, osm, costs=None, keep_only=None):
        """keep_only: the areas where walkers keep to marked trails (see off_limits), or None."""
        self.routes = osm.routes
        ways = osm.ways
        banned = off_limits(osm, keep_only)
        self.off_limits = len(banned)
        self.keep_only = keep_only
        all_nodes = np.concatenate([w.nodes for w in ways]) if ways else np.zeros(0, np.int64)
        self.node_ids, inv = np.unique(all_nodes, return_inverse=True)
        n = len(self.node_ids)
        self.lat = np.zeros(n)
        self.lon = np.zeros(n)

        src, dst, length, cost, way_idx = [], [], [], [], []
        cost0 = []  # the old costs (no walk_cost), for places the path-first costs leave without a route
        marked_idx = []
        pos = 0
        for wi, w in enumerate(ways):
            k = len(w.nodes)
            idx = inv[pos : pos + k]
            pos += k
            self.lat[idx] = w.lats
            self.lon[idx] = w.lons
            marked = bool(w.routes)
            # A marked T5 trail with chains (Veľký Rozsutec from Medziholie) is walked; unmarked T4-T5 and any T6
            # are not (report 37 L10). Trips over T4+ are rated hard (trips.py).
            if w.sac >= 6 or (w.sac >= 4 and not marked) or wi in banned:
                continue
            if marked:
                marked_idx.append(idx)
            f = way_cost(w, costs)
            f0 = way_cost(w, None)
            seg = haversine(w.lats[:-1], w.lons[:-1], w.lats[1:], w.lons[1:])
            a, b = idx[:-1], idx[1:]
            if w.oneway >= 0:
                src.append(a), dst.append(b), length.append(seg), cost.append(seg * f), way_idx.append(np.full(k - 1, wi))
                cost0.append(seg * f0)
            if w.oneway <= 0:
                src.append(b), dst.append(a), length.append(seg), cost.append(seg * f), way_idx.append(np.full(k - 1, wi))
                cost0.append(seg * f0)

        cat = lambda xs, dt: np.concatenate(xs).astype(dt) if xs else np.zeros(0, dt)
        src, dst = cat(src, np.int64), cat(dst, np.int64)
        length, cost, way_idx = cat(length, float), cat(cost, float), cat(way_idx, np.int64)
        cost = np.maximum(cost, 0.01)  # scipy treats explicit zeros as missing edges
        # keep the cheapest edge per (src, dst) pair
        key = src * n + dst
        order = np.lexsort((cost, key))
        key, first = np.unique(key[order], return_index=True)
        sel = order[first]
        self.edge_key = key
        self.edge_len = length[sel]
        self.edge_way = way_idx[sel]
        self.n = n
        self.G = csr_matrix((cost[sel], (src[sel], dst[sel])), shape=(n, n))
        self.G.sort_indices()  # data_pos() searches each row
        self.GT = self.G.T.tocsr()
        # The old costs on the same edges: a place that only roads reach gets no sensible path-first route
        # (Vlkolínec, 11 Dec 2026), so it falls back to these (pipeline/trips.py routes_to plain=True).
        self.GT0 = None
        if costs:
            c0 = np.maximum(cat(cost0, float), 0.01)
            self.GT0 = csr_matrix((c0[sel], (src[sel], dst[sel])), shape=(n, n)).T.tocsr()
        # Plain metres, for how far a side trip really is (G weighs marked trails cheaper).
        self.L = csr_matrix((np.maximum(self.edge_len, 0.01), (key // n, key % n)), shape=(n, n)) if n else self.G
        self.ways = ways

        self.proj = LocalProjection()
        xy = self.proj.xy(self.lat, self.lon)
        self.tree = cKDTree(xy) if n else None
        marked_nodes = np.zeros(n, bool)
        if marked_idx:
            marked_nodes[np.concatenate(marked_idx)] = True
        has_edge = np.zeros(n, bool)
        has_edge[src] = True
        has_edge[dst] = True
        self.marked_nodes = np.nonzero(marked_nodes & has_edge)[0]
        self.marked_tree = cKDTree(xy[self.marked_nodes]) if len(self.marked_nodes) else None
        self.routable_nodes = np.nonzero(has_edge)[0]
        self.routable_tree = cKDTree(xy[self.routable_nodes]) if len(self.routable_nodes) else None

    def marked_only_at(self, lat, lon):
        """Whether (lat, lon) lies where walkers must keep to marked trails (TANAP, Pieniny, nature reserves)."""
        if self.keep_only is None:
            return False
        import shapely

        return bool(shapely.contains_xy(self.keep_only, lon, lat))

    # ------------------------------------------------------------ snapping --
    def snap(self, lat, lon, max_m, marked_only=False):
        """Nearest routable node (optionally on a marked trail) within max_m, or None."""
        tree, ids = (self.marked_tree, self.marked_nodes) if marked_only else (self.routable_tree, self.routable_nodes)
        if tree is None:
            return None
        d, i = tree.query(self.proj.xy([lat], [lon])[0], distance_upper_bound=max_m)
        return None if not np.isfinite(d) else int(ids[i])

    # ------------------------------------------------------------- routing --
    def costs_to(self, target, limit, plain=False):
        """Cost from every node to `target`, plus a successor array to walk the path. plain: the old costs."""
        gt = self.GT0 if plain and self.GT0 is not None else self.GT
        dist, pred = dijkstra(gt, directed=True, indices=target, limit=limit, return_predecessors=True)
        return dist, pred

    def costs_from(self, source, limit):
        return dijkstra(self.G, directed=True, indices=source, limit=limit, return_predecessors=True)

    @staticmethod
    def walk_to_target(succ, start, target):
        """Path start -> target from the successor array of costs_to()."""
        path = [start]
        while path[-1] != target:
            nxt = succ[path[-1]]
            if nxt < 0:
                return None
            path.append(int(nxt))
        return path

    @staticmethod
    def walk_from_source(pred, source, end):
        path = [end]
        while path[-1] != source:
            p = pred[path[-1]]
            if p < 0:
                return None
            path.append(int(p))
        return path[::-1]

    def data_pos(self, path):
        """Where the edges of a node path sit in G.data, both ways (to make a walk dearer for a while)."""
        G, out = self.G, []
        for x, y in zip(path[:-1], path[1:]):
            for a, b in ((x, y), (y, x)):
                s, e = G.indptr[a], G.indptr[a + 1]
                j = s + int(np.searchsorted(G.indices[s:e], b))
                if j < e and G.indices[j] == b:
                    out.append(j)
        return np.unique(np.asarray(out, np.int64))

    def edges(self, path):
        """Edge indices along a node path."""
        keys = np.asarray(path[:-1], np.int64) * self.n + np.asarray(path[1:], np.int64)
        return np.searchsorted(self.edge_key, keys)

    def has_oneway(self, path):
        return any(self.ways[w].oneway != 0 for w in self.edge_way[self.edges(path)]) if len(path) > 1 else False



def mark_water(g, lat, lon, near_m=40.0):
    """g.edge_water[i]: edge i runs within near_m of a river or stream (both ends)."""
    g.edge_water = np.zeros(len(g.edge_len), dtype=bool)
    if not len(lat) or g.tree is None:
        return g
    wt = cKDTree(g.proj.xy(lat, lon))
    near = np.zeros(g.n, dtype=bool)
    d, _ = wt.query(g.proj.xy(g.lat, g.lon), distance_upper_bound=near_m)
    near[np.isfinite(d)] = True
    a, b = g.edge_key // g.n, g.edge_key % g.n
    g.edge_water = near[a] & near[b]
    return g
