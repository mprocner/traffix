"""Buduje wszystkie modele gry i zapisuje je do src/assets/models.glb.

Uruchomienie: `blender -b -P blender/build_models.py` albo `python3 blender/build_models.py` z modułem bpy.
Przód pojazdów i fasad: +X. Jednostka: metr. Materiał „paint” jest barwiony w grze.
"""
import math
import os
import random

import bpy  # musi być przed bmesh
import bmesh

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "assets", "models.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)

COL = {
    "paint": (0.8, 0.8, 0.8), "glass": (0.05, 0.08, 0.11), "black": (0.025, 0.026, 0.03), "tire": (0.02, 0.02, 0.022),
    "rim": (0.55, 0.57, 0.6), "chrome": (0.7, 0.72, 0.75), "lampF": (0.72, 0.77, 0.8), "lampR": (0.55, 0.02, 0.02),
    "plate": (0.85, 0.85, 0.82), "trailer": (0.86, 0.87, 0.88), "steel": (0.38, 0.4, 0.43), "busglass": (0.05, 0.08, 0.11),
    "wall": (0.8, 0.8, 0.8), "wall2": (0.62, 0.6, 0.57), "plinth": (0.32, 0.31, 0.3), "roof": (0.3, 0.12, 0.08), "flat": (0.24, 0.25, 0.26),
    "window": (0.1, 0.17, 0.23), "frame": (0.86, 0.87, 0.87), "door": (0.2, 0.12, 0.07), "rail": (0.3, 0.33, 0.36), "sign": (0.75, 0.05, 0.04),
    "curtain": (0.09, 0.2, 0.29), "mullion": (0.5, 0.53, 0.56), "concrete": (0.55, 0.54, 0.52), "bark": (0.16, 0.1, 0.06), "birch": (0.75, 0.74, 0.7),
    "leaf": (0.8, 0.8, 0.8), "wood": (0.33, 0.2, 0.1), "lampglass": (0.95, 0.9, 0.75), "noise": (0.22, 0.36, 0.2), "clear": (0.45, 0.62, 0.68),
    "yellow": (0.85, 0.55, 0.03), "white": (0.85, 0.86, 0.86), "poster": (0.05, 0.25, 0.5),
}
MAT = {}
for n, c in COL.items():
    m = bpy.data.materials.new(n)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*c, 1)
    b.inputs["Roughness"].default_value = 0.7
    MAT[n] = m

parts = []


def obj(name, bm, mat, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MAT[mat])
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    parts.append(o)
    return o


def modify(o, kind, **kw):
    m = o.modifiers.new(kind, kind)
    for k, v in kw.items():
        setattr(m, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    old = o.data
    o.data = me
    bpy.data.meshes.remove(old)


def box(size, loc, mat, bevel=0.0, seg=1, taper=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        top = v.co.z > 0
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
        if taper and top:
            v.co.x *= taper[0]
            v.co.y *= taper[1]
        v.co.x += loc[0]
        v.co.y += loc[1]
        v.co.z += loc[2]
    o = obj("box", bm, mat)
    if bevel:
        modify(o, "BEVEL", width=bevel, segments=seg, limit_method="ANGLE")
    return o


def cyl(r, depth, loc, mat, axis="z", n=16, r2=None, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    for v in bm.verts:
        x, y, z = v.co
        v.co = (x, y, z) if axis == "z" else (x, z, y) if axis == "y" else (z, y, x)
        v.co.x += loc[0]
        v.co.y += loc[1]
        v.co.z += loc[2]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = obj("cyl", bm, mat)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = len(p.vertices) == 4
    return o


def loft(sections, mat, smooth=True, caps=True):
    """sections: [(x, [(y, z), ...] prawa połowa od dołu do góry)] – odbijane względem osi."""
    bm = bmesh.new()
    rings = []
    for x, half in sections:
        pts = [(y, z) for y, z in half] + [(-y, z) for y, z in reversed(half)]
        rings.append([bm.verts.new((x, y, z)) for y, z in pts])
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = obj("loft", bm, mat)
    if smooth:
        shade(o, 38)
    return o


def shade(o, deg):
    for p in o.data.polygons:
        p.use_smooth = True
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < math.radians(deg)
    bm.to_mesh(me)
    bm.free()


def cut(o, cutter):
    m = o.modifiers.new("b", "BOOLEAN")
    m.object = cutter
    m.operation = "DIFFERENCE"
    m.solver = "EXACT"
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me
    parts.remove(cutter)
    bpy.data.objects.remove(cutter)


def finish(name):
    """Łączy części w jeden obiekt."""
    global parts
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    parts = []
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print(f"{name:12s} {tris} trójkątów")
    return o


# ---------------------------------------------------------------- pojazdy
def pchip(pts):
    """Gładka, monotoniczna krzywa przez punkty (x, wartość)."""
    pts = sorted(pts)
    X = [p[0] for p in pts]
    Y = [p[1] for p in pts]
    n = len(X)
    d = [(Y[i + 1] - Y[i]) / (X[i + 1] - X[i]) for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]

    def f(x):
        x = min(max(x, X[0]), X[-1])
        i = 0
        while i < n - 2 and x > X[i + 1]:
            i += 1
        h = X[i + 1] - X[i]
        t = (x - X[i]) / h
        return (2 * t**3 - 3 * t**2 + 1) * Y[i] + (t**3 - 2 * t**2 + t) * h * m[i] + (-2 * t**3 + 3 * t**2) * Y[i + 1] + (t**3 - t**2) * h * m[i + 1]

    return f


def quadmesh(rows, mat, smooth=True, front=False):
    bm = bmesh.new()
    g = [[bm.verts.new(p) for p in r] for r in rows]
    for a, b in zip(g, g[1:]):
        for i in range(len(a) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    if front:
        bm.normal_update()
        if sum(f.normal.x for f in bm.faces) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
    o = obj("strip", bm, mat)
    if smooth:
        shade(o, 40)
    return o


def wheel(x, y, r=0.32, w=0.215, spokes=5, dark=False):
    """Opona z barkiem, felga z ramionami, tarcza hamulcowa."""
    s = 1 if y > 0 else -1
    n = 20
    prof = [(r * 0.68, -w / 2), (r * 0.9, -w / 2), (r, -w / 2 + 0.03), (r, w / 2 - 0.03), (r * 0.93, w / 2), (r * 0.7, w / 2 - 0.004), (r * 0.67, w / 2 - 0.03), (r * 0.62, w / 2 - 0.075)]
    rows = []
    for k in range(n + 1):
        a = 2 * math.pi * k / n
        rows.append([(x + q * math.cos(a), y + s * t, r + q * math.sin(a)) for q, t in prof])
    o = quadmesh([[r0[j] for j in range(6)] for r0 in rows], "tire")
    o2 = quadmesh([[r0[j] for j in (5, 6, 7)] for r0 in rows], "rim")
    for q in (o, o2):
        bm = bmesh.new()
        bm.from_mesh(q.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        if s > 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(q.data)
        bm.free()
    cyl(r * 0.64, 0.02, (x, y + s * (w / 2 - 0.085), r), "black", "y", 14)
    cyl(r * 0.16, 0.05, (x, y + s * (w / 2 - 0.035), r), "rim", "y", 8)
    for k in range(spokes):
        a = math.pi / 2 + 2 * math.pi * k / spokes
        bm = bmesh.new()
        vs = []
        for q, hw, dep in ((r * 0.1, 0.034, 0.02), (r * 0.67, 0.022 + 0.1 * r, 0.034)):
            for t in (-hw, hw):
                vs.append(bm.verts.new((x + q * math.cos(a) - t * math.sin(a), y + s * (w / 2 - dep), r + q * math.sin(a) + t * math.cos(a))))
        f = bm.faces.new((vs[0], vs[1], vs[3], vs[2]))
        f.normal_update()
        if f.normal.y * s < 0:
            f.normal_flip()
        obj("spoke", bm, "black" if dark else "rim")


class Shell:
    """Nadwozie jako jedna powłoka: przekroje poprzeczne co kilka centymetrów, szyby i lampy to jej fragmenty."""

    ROWS = 13

    def __init__(self, top, belt, width, bottom, wheels, r, H, roofw=0.76, glass=None, screens=None, black=(), lampF=None, lampR=None, clad=False, arch=0.05, extra=()):
        self.top, self.belt, self.width, self.bot = pchip(top), pchip(belt), pchip(width), bottom
        self.wheels, self.r, self.ra, self.roofw = wheels, r, r + arch, roofw
        self.x0, self.x1 = min(p[0] for p in top), max(p[0] for p in top)
        self.H = H
        st = {self.x0, self.x1}
        n = 26
        for i in range(n + 1):
            st.add(self.x0 + (self.x1 - self.x0) * i / n)
        for e in (0.03, 0.08, 0.16):
            st.add(self.x0 + e)
            st.add(self.x1 - e)
        for xw in wheels:
            for k in range(9):
                st.add(xw - self.ra * math.cos(math.pi * k / 8))
            st.add(xw - self.ra - 0.004)
            st.add(xw + self.ra + 0.004)
        fixed = set(extra)
        for q in (glass or []):
            fixed.update(q)
        for q in (screens or []):
            fixed.update(q)
        for q in black:
            fixed.update(q)
        for q in (lampF, lampR):
            if q:
                fixed.update(q[:2])
        keep = {x for x in st if any(abs(abs(x - w) - self.ra) < 0.006 for w in wheels)} | {self.x0, self.x1}
        st = {x for x in st if x in keep or all(abs(x - f) > 0.035 for f in fixed)} | fixed
        self.xs = sorted(x for x in st if self.x0 <= x <= self.x1)
        rings = [self.ring(x) for x in self.xs]
        bm = bmesh.new()
        idx = {m: i for i, m in enumerate(("paint", "glass", "black", "lampF", "lampR"))}
        L = [[bm.verts.new(p) for p in r0] for r0 in rings]
        R = [[v if abs(v.co.y) < 1e-6 else bm.verts.new((v.co.x, -v.co.y, v.co.z)) for v in r0] for r0 in L]
        for i in range(len(L) - 1):
            xm = (self.xs[i] + self.xs[i + 1]) / 2
            for j in range(self.ROWS - 1):
                m = "paint"
                if j <= 2 or (clad and j == 3):
                    m = "black"
                t = self.top(xm) - self.belt(xm)
                if j == 8 and glass and any(a < xm < b for a, b in glass):
                    m = "glass"
                if j in (8,) and any(a < xm < b for a, b in black):
                    m = "black"
                if j >= 10 and screens and any(a < xm < b for a, b in screens):
                    m = "glass"
                if lampF and lampF[0] < xm < lampF[1] and lampF[2] <= j <= lampF[3]:
                    m = "lampF"
                if lampR and lampR[0] < xm < lampR[1] and lampR[2] <= j <= lampR[3]:
                    m = "lampR"
                for S, flip in ((L, False), (R, True)):
                    vs = [S[i][j], S[i][j + 1], S[i + 1][j + 1], S[i + 1][j]]
                    u = []
                    for v in vs:
                        if v not in u:
                            u.append(v)
                    if len(u) < 3:
                        continue
                    try:
                        f = bm.faces.new(u if flip else u[::-1])
                    except ValueError:
                        continue
                    f.material_index = idx[m]
        for k, fl in ((0, False), (-1, True)):
            loop = L[k] + [v for v in reversed(R[k]) if v not in L[k]]
            f = bm.faces.new(loop if fl else loop[::-1])
            f.material_index = 0
        bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new("shell")
        bm.to_mesh(me)
        bm.free()
        for m in idx:
            me.materials.append(MAT[m])
        o = bpy.data.objects.new("shell", me)
        bpy.context.collection.objects.link(o)
        parts.append(o)
        shade(o, 33)
        # wyoblone krawędzie nadkoli
        for xw in wheels:
            for sd in (1, -1):
                rows = []
                for k in range(15):
                    a = math.pi * k / 14
                    row = []
                    for q, d in ((self.ra - 0.012, -0.03), (self.ra - 0.004, 0.012), (self.ra + 0.035, 0.014), (self.ra + 0.05, -0.006)):
                        x, z = xw - q * math.cos(a), r + q * math.sin(a)
                        row.append((x, sd * (self.side(x, max(z, bottom + 0.1)) + d), z))
                    rows.append(row if sd > 0 else row[::-1])
                quadmesh(rows, "black" if clad else "paint")

    def arch(self, x):
        for xw in self.wheels:
            if abs(x - xw) <= self.ra + 0.001:
                return self.r + math.sqrt(max(0, self.ra**2 - (x - xw) ** 2))
        return self.bot

    def ring(self, x):
        w, zb, zt, b, ar = self.width(x), self.belt(x), self.top(x), self.bot, self.arch(x)
        lift = max(0, 0.16 - min(x - self.x0, self.x1 - x)) * 0.5  # zderzaki podcięte od dołu
        b += lift
        ar = max(ar, b)
        inner = w * 0.64
        h = zb - b
        z = lambda k, g: max(b + h * k, ar + g)
        t = max(0.0, min(1.0, (zt - zb) / max(0.2, self.H - zb)))
        yr = w * (0.955 - (0.955 - self.roofw) * t)
        return [
            (x, 0, b), (x, inner, b), (x, inner, ar), (x, w * 0.955, ar),
            (x, w * 0.985, z(0.2, 0.006)), (x, w, z(0.5, 0.012)), (x, w * 0.995, z(0.74, 0.018)), (x, w * 0.975, max(zb - 0.035, ar + 0.024)),
            (x, w * 0.945, zb),
            (x, yr, zb + (zt - zb) * 0.87), (x, yr - w * 0.085 * (0.6 + 0.4 * t), zb + (zt - zb) * 0.965),
            (x, yr * 0.5, zt - 0.008 * (1 - t) - 0.004), (x, 0, zt),
        ]

    def side(self, x, z):
        """Szerokość połówki nadwozia na wysokości z."""
        r = [p for p in self.ring(x)[3:]]
        for a, b in zip(r, r[1:]):
            if a[2] <= z <= b[2] and b[2] > a[2]:
                return a[1] + (b[1] - a[1]) * (z - a[2]) / (b[2] - a[2])
        return r[0][1] if z < r[0][2] else r[-2][1]

    def seam(self, pts, w=0.011):
        """Szczelina drzwi: pts = [(x, z)]."""
        for sd in (1, -1):
            rows = []
            for (x, z), (x2, z2) in zip(pts, pts[1:]):
                n = max(1, int(math.hypot(x2 - x, z2 - z) / 0.12))
                dx, dz = x2 - x, z2 - z
                l = math.hypot(dx, dz)
                nx, nz = -dz / l * w / 2, dx / l * w / 2
                for k in range(n + 1):
                    a, c = x + dx * k / n, z + dz * k / n
                    row = [(a - nx, sd * (self.side(a, c) + 0.003), c - nz), (a + nx, sd * (self.side(a, c) + 0.003), c + nz)]
                    rows.append(row if sd < 0 else row[::-1])
            bm = bmesh.new()
            g = [[bm.verts.new(p) for p in r] for r in rows]
            for a, b in zip(g, g[1:]):
                bm.faces.new((a[0], a[1], b[1], b[0]))
            o = obj("seam", bm, "black")
            for p in o.data.polygons:
                if p.normal.y * sd < 0:
                    p.flip()

    def handle(self, x, z, l=0.17):
        for sd in (1, -1):
            box((l, 0.03, 0.028), (x, sd * (self.side(x, z) + 0.012), z), "paint", 0.008)

    def mirror(self, x, z, k=1.0):
        for sd in (1, -1):
            y = self.side(x, z)
            box((0.06, 0.12, 0.03), (x, sd * (y + 0.03), z + 0.01), "black")
            box((0.13 * k, 0.2 * k, 0.135 * k), (x - 0.01, sd * (y + 0.15 * k), z + 0.05 * k), "paint", 0.035, 2)
            box((0.01, 0.16 * k, 0.1 * k), (x - 0.078 * k, sd * (y + 0.15 * k), z + 0.05 * k), "glass")


def face_details(sh, W, grille, intake, plate_f, plate_r, suv=False, dual=True):
    """Pas przedni i tylny. grille/intake = (szer., wys., z)."""
    xf, xr = sh.x1, sh.x0
    gw, gh, gz = grille
    box((0.03, gw, gh), (xf + 0.004, 0, gz), "black", 0.012)
    for k in range(3):
        box((0.02, gw * 0.95, 0.012), (xf + 0.018, 0, gz - gh / 2 + gh * (k + 0.75) / 3.4), "chrome")
    cyl(0.055, 0.02, (xf + 0.026, 0, gz + gh * 0.1), "chrome", "x", 14)
    iw, ih, iz = intake
    box((0.03, iw, ih), (xf + 0.002, 0, iz), "black", 0.015)
    for sd in (1, -1):
        cyl(0.045, 0.02, (xf - 0.0, sd * (iw / 2 + 0.05), iz), "lampF", "x", 10)
        box((0.012, 0.24, 0.035), (xr - 0.002, sd * W * 0.3, sh.bot + 0.2), "lampR")
        if dual:
            cyl(0.035, 0.09, (xr + 0.02, sd * W * 0.32, sh.bot + 0.07), "chrome", "x", 10)
    box((0.02, 0.52, 0.112), (xf + 0.024, 0, plate_f), "plate")
    box((0.02, 0.52, 0.112), (xr - 0.012, 0, plate_r), "plate")
    box((0.03, W * 0.68, 0.13), (xr + 0.004, 0, sh.bot + 0.13), "black", 0.012)
    cyl(0.05, 0.015, (xr - 0.004, 0, plate_r + 0.17), "chrome", "x", 14)


def lights_front(sh, w, h, z, y, drl=True):
    for sd in (1, -1):
        box((0.03, w, h), (sh.x1 - 0.002, sd * y, z), "lampF", 0.012)
        if drl:
            box((0.012, w * 0.95, 0.018), (sh.x1 + 0.014, sd * y, z - h / 2 + 0.012), "white")


def lights_rear(sh, w, h, z, y):
    for sd in (1, -1):
        box((0.03, w, h), (sh.x0 + 0.004, sd * y, z), "lampR", 0.012)


def wipers(x, z, w):
    for y in (-0.05, 0.5 * w):
        box((0.34, 0.02, 0.012), (x - 0.13, y - 0.12, z + 0.075), "black")


def lowpoly(name, ratio):
    """Uproszczona kopia do rysowania z daleka."""
    src = bpy.data.objects[name]
    o = src.copy()
    o.data = src.data.copy()
    o.name = name + "_lo"
    bpy.context.collection.objects.link(o)
    m = o.modifiers.new("d", "DECIMATE")
    m.ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
    o.data = me


def wheels4(sh, W, r, w=0.215, spokes=5, dark=False):
    for x in sh.wheels:
        for sd in (1, -1):
            wheel(x, sd * (W / 2 - w / 2 - 0.012), r, w, spokes, dark)


def antenna(x, z):
    loft([(x - 0.09, [(0.02, z), (0.004, z + 0.055)]), (x + 0.07, [(0.012, z), (0.002, z + 0.008)])], "paint", False)


# --- liftback klasy średniej: 4,69 × 1,83 × 1,47 m, rozstaw osi 2,69 m
W = 1.83
sh = Shell(
    top=[(2.345, 0.66), (2.31, 0.74), (2.15, 0.82), (1.7, 0.905), (1.2, 0.965), (0.98, 1.0), (0.55, 1.23), (0.12, 1.425), (-0.35, 1.47), (-0.95, 1.44), (-1.5, 1.28), (-1.98, 1.09), (-2.2, 1.06), (-2.345, 0.99)],
    belt=[(2.345, 0.63), (2.15, 0.76), (1.7, 0.86), (1.1, 0.925), (0, 0.955), (-1.2, 0.99), (-2.0, 1.01), (-2.345, 0.955)],
    width=[(2.345, 0.62), (2.3, 0.72), (2.18, 0.82), (1.95, 0.885), (1.5, 0.912), (0, 0.915), (-1.4, 0.915), (-1.95, 0.89), (-2.2, 0.85), (-2.3, 0.79), (-2.345, 0.72)],
    bottom=0.19, wheels=(-1.29, 1.4), r=0.325, H=1.47, glass=[(-1.62, 0.78)], screens=[(0.17, 1.0), (-1.92, -1.02)], black=[(-0.36, -0.26), (-1.24, -1.18)], lampF=(1.96, 2.33, 6, 7), lampR=(-2.33, -2.06, 6, 7), extra=(0.3,))
sh.seam([(1.02, 0.36), (1.0, 0.7), (0.86, 0.93)])
sh.seam([(-0.3, 0.3), (-0.31, 0.95)])
sh.seam([(-0.86, 0.36), (-1.0, 0.7), (-1.24, 0.96)])
sh.seam([(1.02, 0.3), (-0.82, 0.3)])
sh.handle(-0.1, 0.84)
sh.handle(-1.02, 0.86)
sh.mirror(0.72, 0.96)
wheels4(sh, W, 0.325)
face_details(sh, W, (0.84, 0.15, 0.575), (1.0, 0.13, 0.33), 0.45, 0.78)
lights_front(sh, 0.2, 0.085, 0.605, 0.52)
lights_rear(sh, 0.24, 0.1, 0.88, 0.6)
wipers(0.95, 0.985, 0.7)
antenna(-0.85, 1.445)
finish("car_sedan")

# --- kompakt hatchback: 4,28 × 1,79 × 1,48 m
W = 1.79
sh = Shell(
    top=[(2.14, 0.66), (2.1, 0.75), (1.95, 0.83), (1.5, 0.93), (1.05, 0.99), (0.86, 1.02), (0.45, 1.25), (0.06, 1.44), (-0.4, 1.485), (-1.2, 1.45), (-1.62, 1.39), (-1.93, 1.1), (-2.06, 0.98), (-2.14, 0.86)],
    belt=[(2.14, 0.63), (1.95, 0.77), (1.5, 0.88), (0.9, 0.945), (0, 0.97), (-1.0, 1.0), (-1.7, 1.02), (-2.0, 0.96), (-2.14, 0.82)],
    width=[(2.14, 0.62), (2.1, 0.71), (1.98, 0.81), (1.75, 0.87), (1.3, 0.893), (0, 0.895), (-1.3, 0.895), (-1.8, 0.87), (-2.03, 0.82), (-2.14, 0.72)],
    bottom=0.19, wheels=(-1.31, 1.31), r=0.32, H=1.485, glass=[(-1.42, 0.66)], screens=[(0.1, 0.88), (-1.96, -1.66)], black=[(-0.4, -0.3)], lampF=(1.76, 2.12, 6, 7), lampR=(-2.1, -1.84, 6, 7))
sh.seam([(0.9, 0.36), (0.88, 0.7), (0.76, 0.95)])
sh.seam([(-0.34, 0.3), (-0.35, 0.97)])
sh.seam([(-0.86, 0.36), (-1.02, 0.72), (-1.22, 0.98)])
sh.seam([(0.9, 0.3), (-0.82, 0.3)])
sh.handle(-0.14, 0.85)
sh.handle(-1.0, 0.87)
sh.mirror(0.62, 0.98)
wheels4(sh, W, 0.32, 0.21, 5)
face_details(sh, W, (0.9, 0.09, 0.61), (1.05, 0.16, 0.34), 0.46, 0.62, dual=False)
lights_front(sh, 0.18, 0.09, 0.615, 0.54)
lights_rear(sh, 0.2, 0.12, 0.8, 0.6)
wipers(0.84, 1.005, 0.7)
box((0.22, 1.14, 0.03), (-1.68, 0, 1.415), "paint", 0.012)
antenna(-1.3, 1.45)
finish("car_hatch")

# --- SUV: 4,43 × 1,84 × 1,63 m, czarne nakładki
W = 1.84
sh = Shell(
    top=[(2.215, 0.8), (2.18, 0.9), (2.03, 0.98), (1.6, 1.06), (1.15, 1.11), (0.95, 1.14), (0.5, 1.39), (0.1, 1.575), (-0.4, 1.63), (-1.3, 1.595), (-1.72, 1.53), (-2.0, 1.22), (-2.13, 1.08), (-2.215, 0.95)],
    belt=[(2.215, 0.77), (2.03, 0.92), (1.6, 1.01), (0.95, 1.07), (0, 1.09), (-1.0, 1.13), (-1.7, 1.18), (-2.05, 1.08), (-2.215, 0.91)],
    width=[(2.215, 0.68), (2.17, 0.77), (2.05, 0.85), (1.8, 0.9), (1.4, 0.918), (0, 0.92), (-1.4, 0.92), (-1.85, 0.9), (-2.1, 0.85), (-2.215, 0.77)],
    bottom=0.25, wheels=(-1.33, 1.34), r=0.355, H=1.63, glass=[(-1.55, 0.74)], screens=[(0.14, 0.97), (-2.02, -1.76)], black=[(-0.4, -0.3), (-1.2, -1.14)], lampF=(1.8, 2.19, 6, 7), lampR=(-2.18, -1.92, 6, 7), clad=True, arch=0.06)
sh.seam([(0.95, 0.5), (0.95, 0.8), (0.84, 1.08)])
sh.seam([(-0.34, 0.42), (-0.35, 1.09)])
sh.seam([(-0.84, 0.5), (-1.02, 0.85), (-1.2, 1.12)])
sh.handle(-0.14, 0.97)
sh.handle(-1.0, 1.0)
sh.mirror(0.7, 1.1, 1.1)
wheels4(sh, W, 0.355, 0.225, 5, True)
face_details(sh, W, (0.86, 0.2, 0.72), (1.1, 0.17, 0.43), 0.56, 0.74)
lights_front(sh, 0.2, 0.08, 0.79, 0.56)
lights_rear(sh, 0.24, 0.1, 0.92, 0.62)
wipers(0.92, 1.12, 0.7)
for sd in (1, -1):
    box((1.75, 0.035, 0.035), (-0.65, sd * 0.6, 1.655), "chrome", 0.01)
    for x in (-1.45, -0.65, 0.15):
        box((0.1, 0.035, 0.05), (x, sd * 0.6, 1.625), "black")
box((0.02, 0.8, 0.1), (2.225, 0, 0.32), "chrome", 0.01)
antenna(-1.45, 1.59)
finish("car_suv")

# --- kombi: 4,77 × 1,83 × 1,50 m
sh = Shell(
    top=[(2.385, 0.66), (2.35, 0.74), (2.18, 0.82), (1.75, 0.905), (1.25, 0.965), (1.02, 1.0), (0.6, 1.23), (0.18, 1.43), (-0.3, 1.48), (-1.3, 1.465), (-1.95, 1.41), (-2.2, 1.13), (-2.31, 0.98), (-2.385, 0.85)],
    belt=[(2.385, 0.63), (2.18, 0.76), (1.75, 0.86), (1.1, 0.925), (0, 0.955), (-1.2, 0.98), (-2.0, 1.0), (-2.25, 0.94), (-2.385, 0.81)],
    width=[(2.385, 0.62), (2.34, 0.72), (2.22, 0.82), (1.98, 0.885), (1.5, 0.912), (0, 0.915), (-1.5, 0.915), (-2.05, 0.89), (-2.28, 0.84), (-2.385, 0.74)],
    bottom=0.19, wheels=(-1.31, 1.42), r=0.325, H=1.48, glass=[(-1.98, 0.82)], screens=[(0.22, 1.04), (-2.22, -1.98)], black=[(-0.34, -0.24), (-1.26, -1.17)], lampF=(1.98, 2.37, 6, 7), lampR=(-2.36, -2.08, 6, 7))
sh.seam([(1.04, 0.36), (1.02, 0.7), (0.88, 0.93)])
sh.seam([(-0.28, 0.3), (-0.29, 0.95)])
sh.seam([(-0.88, 0.36), (-1.02, 0.7), (-1.22, 0.96)])
sh.seam([(1.02, 0.3), (-0.84, 0.3)])
sh.handle(-0.08, 0.84)
sh.handle(-1.02, 0.86)
sh.mirror(0.75, 0.96)
wheels4(sh, W, 0.325, 0.22, 7)
face_details(sh, W, (0.92, 0.16, 0.57), (1.05, 0.12, 0.33), 0.44, 0.64)
lights_front(sh, 0.2, 0.08, 0.6, 0.53)
lights_rear(sh, 0.26, 0.09, 0.82, 0.6)
wipers(1.0, 0.985, 0.7)
for sd in (1, -1):
    box((2.0, 0.03, 0.03), (-0.85, sd * 0.61, 1.5), "chrome", 0.01)
    for x in (-1.75, -0.85, 0.05):
        box((0.12, 0.03, 0.05), (x, sd * 0.61, 1.47), "black")
antenna(-1.6, 1.455)
finish("car_kombi")

# --- auto miejskie: 3,60 × 1,65 × 1,50 m
W = 1.65
sh = Shell(
    top=[(1.8, 0.7), (1.76, 0.8), (1.63, 0.88), (1.3, 0.97), (1.0, 1.03), (0.84, 1.06), (0.5, 1.28), (0.18, 1.455), (-0.25, 1.505), (-0.95, 1.475), (-1.38, 1.4), (-1.62, 1.1), (-1.73, 0.98), (-1.8, 0.85)],
    belt=[(1.8, 0.67), (1.63, 0.82), (1.3, 0.92), (0.85, 0.975), (0, 0.99), (-0.9, 1.03), (-1.45, 1.05), (-1.7, 0.96), (-1.8, 0.81)],
    width=[(1.8, 0.58), (1.76, 0.67), (1.65, 0.76), (1.45, 0.81), (1.1, 0.824), (0, 0.825), (-1.0, 0.825), (-1.5, 0.8), (-1.72, 0.75), (-1.8, 0.67)],
    bottom=0.19, wheels=(-1.14, 1.16), r=0.295, H=1.505, glass=[(-1.18, 0.66)], screens=[(0.22, 0.86), (-1.64, -1.42)], black=[(-0.42, -0.32)], lampF=(1.48, 1.78, 6, 7), lampR=(-1.77, -1.5, 6, 8))
sh.seam([(0.78, 0.36), (0.78, 0.72), (0.68, 0.97)])
sh.seam([(-0.38, 0.3), (-0.39, 0.99)])
sh.seam([(-0.72, 0.36), (-0.84, 0.7), (-0.98, 1.02)])
sh.seam([(0.78, 0.3), (-0.7, 0.3)])
sh.handle(-0.2, 0.88)
sh.handle(-0.78, 0.9)
sh.mirror(0.56, 1.01)
wheels4(sh, W, 0.295, 0.19, 5)
face_details(sh, W, (0.62, 0.07, 0.66), (0.95, 0.19, 0.36), 0.5, 0.62, dual=False)
lights_front(sh, 0.16, 0.11, 0.655, 0.48)
lights_rear(sh, 0.16, 0.14, 0.82, 0.54)
wipers(0.82, 1.045, 0.6)
finish("car_mini")

# --- furgon z wysokim dachem: 5,95 × 2,05 × 2,55 m
W = 2.05
sh = Shell(
    top=[(2.975, 0.92), (2.94, 1.05), (2.75, 1.17), (2.4, 1.31), (2.12, 1.42), (1.6, 1.98), (1.2, 2.32), (0.8, 2.47), (0.3, 2.53), (-1.0, 2.55), (-2.9, 2.54), (-2.975, 2.48)],
    belt=[(2.975, 0.88), (2.75, 1.08), (2.4, 1.2), (2.0, 1.3), (1.0, 1.36), (-2.9, 1.36), (-2.975, 1.35)],
    width=[(2.975, 0.76), (2.9, 0.87), (2.7, 0.955), (2.3, 1.0), (1.6, 1.02), (0, 1.025), (-2.8, 1.02), (-2.975, 0.99)],
    bottom=0.27, wheels=(-1.62, 1.98), r=0.35, H=2.55, roofw=0.9, glass=[(0.72, 1.72)], screens=[(1.18, 2.14)], lampF=(2.5, 2.94, 6, 8), arch=0.06)
sh.seam([(1.42, 0.5), (1.72, 0.95), (1.72, 1.33)])
sh.seam([(0.62, 0.4), (0.62, 2.25)])
sh.seam([(-0.75, 0.4), (-0.75, 2.25)])
sh.seam([(0.6, 0.38), (-0.75, 0.38)])
sh.seam([(0.6, 1.42), (-2.6, 1.42)], 0.03)
sh.handle(0.8, 1.1, 0.2)
sh.handle(0.42, 1.1, 0.2)
wheels4(sh, W, 0.35, 0.235, 6)
for sd in (1, -1):
    box((0.18, 0.2, 0.36), (1.62, sd * 1.17, 1.52), "black", 0.05, 2)
    box((0.01, 0.15, 0.3), (1.525, sd * 1.17, 1.52), "glass")
    box((0.03, 0.12, 0.62), (-2.975, sd * 0.92, 1.05), "lampR", 0.01)
    box((1.6, 0.03, 0.12), (-0.5, sd * 1.03, 0.62), "black", 0.01)
    box((0.02, 0.62, 0.62), (-2.985, sd * 0.42, 1.95), "glass", 0.01)
    box((0.05, 0.26, 0.17), (2.955, sd * 0.68, 0.86), "lampF", 0.02)
box((0.02, 0.014, 2.0), (-2.985, 0, 1.45), "black")
box((0.05, 1.0, 0.2), (2.975, 0, 0.8), "black", 0.02)
box((0.05, 1.5, 0.2), (2.965, 0, 0.5), "black", 0.02)
box((0.1, 1.9, 0.18), (-2.98, 0, 0.42), "black", 0.03)
box((0.02, 0.52, 0.112), (3.0, 0, 0.62), "plate")
box((0.02, 0.52, 0.112), (-3.035, 0, 0.45), "plate")
cyl(0.06, 0.02, (3.0, 0, 0.84), "chrome", "x", 14)
wipers(2.1, 1.41, 0.9)
finish("van")


def bigwheel(x, y, r=0.5, w=0.3, twin=False):
    s = 1 if y > 0 else -1
    if twin:
        cyl(r, w * 0.92, (x, y - s * (w + 0.03), r), "tire", "y", 20)
    n = 22
    prof = [(r * 0.58, -w / 2), (r * 0.94, -w / 2), (r, -w / 2 + 0.03), (r, w / 2 - 0.03), (r * 0.94, w / 2), (r * 0.6, w / 2 - 0.01)]
    rows = [[(x + q * math.cos(2 * math.pi * k / n), y + s * t, r + q * math.sin(2 * math.pi * k / n)) for q, t in prof] for k in range(n + 1)]
    o = quadmesh(rows, "tire")
    if s > 0:
        o.data.flip_normals()
    d = -0.09 if twin else 0.02
    cyl(r * 0.6, 0.03, (x, y + s * (w / 2 + d - 0.05), r), "rim", "y", 18)
    cyl(r * 0.24, 0.09, (x, y + s * (w / 2 + d - 0.02), r), "rim", "y", 12)
    for k in range(10):
        a = 2 * math.pi * k / 10
        cyl(0.018, 0.03, (x + r * 0.36 * math.cos(a), y + s * (w / 2 + d - 0.03), r + r * 0.36 * math.sin(a)), "black", "y", 6)


# --- ciągnik siodłowy 4×2 z wysoką kabiną sypialną (x = 0 pośrodku ramy)
box((5.7, 0.9, 0.28), (-0.15, 0, 0.86), "black")
sh = Shell(
    top=[(0.72, 3.62), (0.8, 3.72), (1.5, 3.74), (2.1, 3.6), (2.45, 3.3), (2.72, 2.92), (2.98, 1.86), (3.03, 1.72)],
    belt=[(0.72, 1.7), (2.5, 1.7), (2.98, 1.68), (3.03, 1.64)],
    width=[(0.72, 1.2), (0.85, 1.235), (2.2, 1.245), (2.7, 1.22), (2.92, 1.14), (3.03, 1.0)],
    bottom=0.42, wheels=(2.03,), r=0.5, H=3.74, roofw=0.9, arch=0.09)
sh.seam([(2.62, 1.0), (2.64, 2.72)], 0.016)
sh.seam([(1.42, 1.15), (1.42, 2.75)], 0.016)
sh.seam([(1.42, 2.75), (2.64, 2.75)], 0.016)
rows = []
for k in range(9):  # szyba czołowa
    y = -1.09 + 2.18 * k / 8
    d = 0.1 * abs(y / 1.09) ** 2.5
    rows.append([(3.0 - d, y, 1.78), (2.86 - d, y, 2.35), (2.735 - d, y, 2.86)])
quadmesh(rows, "glass", front=True)
rows = []
for k in range(9):  # osłona przeciwsłoneczna
    y = -1.15 + 2.3 * k / 8
    d = 0.1 * abs(y / 1.15) ** 2.5
    rows.append([(2.93 - d, y, 2.82), (2.99 - d, y, 2.86), (2.86 - d, y, 3.0), (2.6 - d, y, 3.03)])
quadmesh(rows, "black", front=True)
for sd in (1, -1):
    box((0.95, 0.02, 0.8), (2.08, sd * 1.18, 2.25), "glass", 0.008)
    box((0.42, 0.02, 0.42), (1.02, sd * 1.16, 2.5), "glass", 0.008)
    box((0.13, 0.05, 0.9), (2.72, sd * 1.46, 2.3), "black", 0.04, 2)
    box((0.14, 0.26, 0.86), (2.74, sd * 1.4, 2.3), "black", 0.05, 2)
    box((0.02, 0.2, 0.74), (2.66, sd * 1.4, 2.3), "glass")
    box((0.05, 0.3, 0.03), (2.7, sd * 1.24, 2.72), "black")
    box((0.12, 0.44, 0.17), (2.985, sd * 0.86, 0.86), "lampF", 0.03)
    box((0.02, 0.4, 0.02), (3.05, sd * 0.86, 0.96), "white")
    cyl(0.07, 0.03, (3.04, sd * 0.85, 0.55), "lampF", "x", 10)
    box((0.55, 0.06, 0.16), (2.62, sd * 1.22, 0.62), "steel", 0.02)
    box((0.45, 0.06, 0.05), (2.62, sd * 1.24, 0.94), "steel")
    # owiewki boczne i zbiorniki
    box((0.65, 0.05, 2.3), (0.42, sd * 1.19, 2.4), "paint", 0.02)
    o = cyl(0.33, 1.35, (-0.25, sd * 0.88, 0.76), "chrome", "x", 18)
    for x in (-0.65, 0.12):
        cyl(0.336, 0.05, (x, sd * 0.88, 0.76), "black", "x", 18)
    box((1.7, 0.07, 0.42), (-0.15, sd * 1.2, 0.62), "paint", 0.03)
    bigwheel(2.03, sd * 1.05, 0.5, 0.31)
    bigwheel(-1.72, sd * 1.06, 0.5, 0.29, True)
    rows = []
    for k in range(9):  # błotniki
        a = math.pi * (0.08 + 0.84 * k / 8)
        rows.append([(-1.72 - 0.6 * math.cos(a), sd * 0.6, 0.5 + 0.6 * math.sin(a)), (-1.72 - 0.6 * math.cos(a), sd * 1.24, 0.5 + 0.6 * math.sin(a))][::sd])
    quadmesh(rows, "black")
    box((0.04, 0.4, 0.14), (-3.0, sd * 0.85, 0.8), "lampR", 0.01)
box((0.06, 1.56, 0.62), (3.025, 0, 1.24), "black", 0.03)
for k in range(5):
    box((0.03, 1.46, 0.022), (3.055, 0, 1.0 + k * 0.12), "chrome")
cyl(0.09, 0.02, (3.06, 0, 1.4), "chrome", "x", 16)
box((0.14, 2.3, 0.4), (2.99, 0, 0.6), "paint", 0.05, 2)
box((0.05, 1.2, 0.16), (3.05, 0, 0.58), "black", 0.02)
box((0.02, 0.52, 0.112), (3.08, 0, 0.58), "plate")
for y in (-0.8, -0.27, 0.27, 0.8):
    box((0.05, 0.12, 0.04), (2.4, y, 3.42), "yellow", 0.01)
cyl(0.45, 0.1, (-1.55, 0, 1.1), "steel", "z", 18)
cyl(0.09, 2.5, (0.62, -1.0, 2.0), "chrome", "z", 10)
finish("tractor")

# --- naczepa kurtynowa (x = 0 przy sworzniu, tył na -10,5 m)
L = 11.7
box((L, 2.5, 2.6), (-L / 2 + 1.15, 0, 2.62), "paint", 0.02)
for z, h in ((1.24, 0.16), (3.95, 0.12)):
    box((L + 0.03, 2.55, h), (-L / 2 + 1.15, 0, z), "steel", 0.02)
for sd in (1, -1):
    for i in range(20):  # fałdy plandeki i pasy
        x = 0.85 - i * 0.585
        box((0.035, 0.012, 2.5), (x, sd * 1.256, 2.6), "steel" if i % 2 else "white")
        box((0.07, 0.03, 0.1), (x, sd * 1.265, 1.36), "black")
    box((5.2, 0.05, 0.62), (-3.6, sd * 1.18, 0.82), "white", 0.02)
    for x in (0.2,):
        box((0.1, 0.1, 0.8), (-1.3, sd * 0.8, 0.8), "steel")
    box((0.05, 0.42, 0.13), (-10.6, sd * 0.98, 0.98), "lampR", 0.01)
    box((0.05, 0.12, 0.13), (-10.6, sd * 0.62, 0.98), "yellow", 0.01)
    for y in (0.32, 0.85):
        cyl(0.02, 2.55, (-10.6, sd * y, 2.62), "chrome", "z", 6)
        box((0.05, 0.2, 0.04), (-10.61, sd * y, 1.9), "steel")
    for x in (-6.85, -8.15, -9.45):
        bigwheel(x, sd * 1.05, 0.49, 0.36)
    for x in (-3, -6, -9):
        box((0.1, 0.02, 0.05), (x, sd * 1.285, 1.24), "yellow")
box((0.02, 0.014, 2.55), (-10.58, 0, 2.62), "black")
box((L - 1.4, 0.95, 0.24), (-L / 2 + 0.4, 0, 1.06), "black")
box((3.7, 2.3, 0.05), (-8.15, 0, 1.08), "black")
box((0.1, 2.4, 0.13), (-10.5, 0, 0.55), "steel", 0.02)
box((0.03, 0.52, 0.112), (-10.62, 0, 0.98), "plate")
for y in (-0.95, 0.95):
    box((0.06, 0.6, 0.12), (-10.56, y, 0.56), "sign")
finish("trailer")

# --- niskopodłogowy autobus miejski: 12,0 × 2,55 × 3,1 m
sh = Shell(
    top=[(6.0, 2.55), (5.93, 2.84), (5.7, 2.98), (5.2, 3.02), (-5.7, 3.02), (-5.93, 2.95), (-6.0, 2.82)],
    belt=[(6.0, 1.12), (5.6, 1.18), (-5.8, 1.18), (-6.0, 1.3)],
    width=[(6.0, 1.02), (5.95, 1.13), (5.8, 1.22), (5.4, 1.27), (0, 1.275), (-5.7, 1.27), (-5.93, 1.22), (-6.0, 1.14)],
    bottom=0.28, wheels=(-2.95, 3.3), r=0.48, H=3.02, roofw=0.955, glass=[(-5.4, 5.62)], black=[(x - 0.05, x + 0.05) for x in (4.35, 2.95, 1.5, 0.1, -1.35, -2.8, -4.2)], arch=0.08)
rows = []
for k in range(11):
    y = -1.0 + 2.0 * k / 10
    d = 0.05 * abs(y / 1.0) ** 3
    rows.append([(6.05 - d, y, 0.98), (6.07 - d, y, 1.7), (6.05 - d, y, 2.42)])
quadmesh(rows, "glass", front=True)
rows = [[(6.05 - 0.05 * abs(y / 1.0) ** 3, y, 2.44), (5.99 - 0.05 * abs(y / 1.0) ** 3, y, 2.86)] for y in [-1.0 + 2.0 * k / 10 for k in range(11)]]
quadmesh(rows, "black", front=True)
box((0.04, 1.3, 0.2), (6.03, 0, 2.63), "yellow", 0.01)
for x in (4.95, 0.75, -4.75):  # drzwi po prawej
    for d in (-0.31, 0.31):
        box((0.58, 0.03, 2.12), (x + d, -1.285, 1.42), "black", 0.01)
        box((0.47, 0.035, 1.95), (x + d, -1.29, 1.44), "glass", 0.01)
for sd in (1, -1):
    bigwheel(3.3, sd * 1.09, 0.48, 0.28)
    bigwheel(-2.95, sd * 1.09, 0.48, 0.28, True)
    box((0.1, 0.36, 0.15), (5.95, sd * 0.86, 0.7), "lampF", 0.03)
    box((0.02, 0.32, 0.02), (6.01, sd * 0.84, 0.8), "white")
    for z in (0.85, 1.02, 1.19):
        cyl(0.07, 0.03, (-6.0, sd * 0.98, z), "lampR", "x", 12)
    box((0.3, 0.06, 0.06), (6.05, sd * 1.12, 2.72), "black", 0.02)
    box((0.1, 0.22, 0.42), (6.2, sd * 1.18, 2.48), "black", 0.05, 2)
for x in (4.2, 2.4, -0.4, -1.8, -3.9):
    sh.seam([(x, 0.4), (x, 1.12)])
box((0.03, 1.8, 0.95), (-6.0, 0, 2.2), "glass", 0.02)
box((0.03, 1.5, 0.75), (-6.0, 0, 1.12), "black", 0.02)
for k in range(5):
    box((0.02, 1.4, 0.02), (-6.02, 0, 0.85 + k * 0.13), "steel")
box((0.05, 1.7, 0.16), (6.0, 0, 0.42), "black", 0.02)
box((0.02, 0.52, 0.112), (6.03, 0, 0.55), "plate")
box((0.02, 0.52, 0.112), (-6.03, 0, 0.55), "plate")
cyl(0.09, 0.02, (6.03, 0, 0.84), "chrome", "x", 14)
box((3.6, 1.8, 0.24), (-3.4, 0, 3.11), "white", 0.09, 2)
box((1.9, 1.7, 0.2), (2.6, 0, 3.1), "white", 0.08, 2)
finish("bus")

for n in ("car_sedan", "car_hatch", "car_suv", "car_kombi", "car_mini", "van", "tractor", "trailer", "bus"):
    lowpoly(n, 0.16)


# ---------------------------------------------------------------- budynki
def windows(face, cols, rows, W, H0, FH, ww, wh, dist, mat="window", skip=None):
    """face: 0 = +x, 1 = +y, 2 = -x, 3 = -y."""
    ca, sa = round(math.cos(face * math.pi / 2)), round(math.sin(face * math.pi / 2))
    for r in range(rows):
        for c in range(cols):
            if skip and skip(c, r):
                continue
            u = (c + 0.5) / cols * W - W / 2
            z = H0 + r * FH + FH * 0.52
            for (w, h, d, m) in ((ww + 0.16, wh + 0.16, 0.02, "frame"), (ww, wh, 0.09, mat)):
                x, y = dist, u
                size = (d * 2, w, h) if face % 2 == 0 else (w, d * 2, h)
                box(size, (x * ca - y * sa, x * sa + y * ca, z), m)


def block(name, floors, W, D):
    FH = 2.9
    H = floors * FH + 1
    box((D, W, H), (0, 0, H / 2), "wall")
    box((D + 0.12, W + 0.12, 1.0), (0, 0, 0.5), "plinth")
    box((D + 0.3, W + 0.3, 0.35), (0, 0, H + 0.1), "flat")
    n = int(W // 3.2)
    windows(0, n, floors, W, 1, FH, 1.7, 1.45, D / 2)
    windows(2, n, floors, W, 1, FH, 1.5, 1.45, D / 2)
    for i in range(n):  # balkony parami
        if i % 3 == 1:
            y = (i + 0.5) / n * W - W / 2
            box((0.06, 2.9, H - 1.2), (D / 2 + 0.02, y, H / 2 + 0.5), "wall2")
            for f in range(floors):
                z = 1 + f * FH
                box((1.3, 2.8, 0.14), (D / 2 + 0.65, y, z + 0.1), "concrete")
                box((0.06, 2.8, 0.95), (D / 2 + 1.27, y, z + 0.62), "rail")
                box((0.05, 1.9, 2.1), (D / 2 + 0.05, y, z + 1.3), "window")
    m = max(1, floors // 5)
    for k in range(m + 1):
        y = (k + 0.5) / (m + 1) * W - W / 2
        box((2.6, 2.6, 2.2), (0, y, H + 1.2), "wall2")
        box((1.4, 2.2, 0.15), (-D / 2 - 0.7, y, 2.9), "concrete")
        box((0.1, 1.5, 2.2), (-D / 2 - 0.02, y, 1.6), "door")
    finish(name)


block("blok5", 5, 34, 11.5)
block("wiezowiec", 11, 21, 14)

# kamienica
FH, W, D, fl = 3.5, 15, 11, 4
H = fl * FH + 0.6
box((D, W, H), (0, 0, H / 2), "wall")
box((D + 0.16, W + 0.16, 0.9), (0, 0, 0.45), "plinth")
box((D + 0.2, W + 0.05, 0.25), (0, 0, FH + 0.7), "frame")
box((D + 0.6, W + 0.1, 0.35), (0, 0, H), "frame")
windows(0, 5, fl - 1, W, FH + 0.6, FH, 1.15, 1.9, D / 2)
windows(2, 5, fl, W, 0.6, FH, 1.15, 1.8, D / 2)
for i in range(5):
    y = (i + 0.5) / 5 * W - W / 2
    if i == 2:
        box((0.12, 1.7, 2.9), (D / 2, y, 1.5), "door")
    else:
        box((0.1, 2.3, 2.2), (D / 2, y, 1.7), "window")
        box((0.9, 2.5, 0.08), (D / 2 + 0.45, y, 3.05), "sign" if i % 2 else "poster")
    if i in (1, 3):
        box((0.8, 1.7, 0.12), (D / 2 + 0.4, y, 2 * FH + 0.7), "concrete")
        box((0.05, 1.7, 0.9), (D / 2 + 0.78, y, 2 * FH + 1.2), "black")
bm = bmesh.new()
h = 3.6
vs = [bm.verts.new(p) for p in [(-D / 2 - 0.35, -W / 2, H + 0.1), (D / 2 + 0.35, -W / 2, H + 0.1), (0, -W / 2, H + h), (-D / 2 - 0.35, W / 2, H + 0.1), (D / 2 + 0.35, W / 2, H + 0.1), (0, W / 2, H + h)]]
for f in [(0, 1, 2), (3, 5, 4), (1, 4, 5, 2), (0, 2, 5, 3), (0, 3, 4, 1)]:
    bm.faces.new([vs[i] for i in f])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj("roof", bm, "roof")
for y in (-4.5, 0, 4.5):
    box((1.6, 1.5, 1.7), (3.0, y, H + 1.5), "wall")
    box((0.08, 1.0, 1.1), (3.82, y, H + 1.5), "window")
    box((1.9, 1.8, 0.12), (3.0, y, H + 2.4), "roof")
for y in (-6.3, 6.3):
    box((0.8, 0.9, 2.2), (-1.4, y, H + 3.2), "plinth")
finish("kamienica")

# dom jednorodzinny
W, D, H = 11, 9, 3.4
box((D, W, H), (0, 0, H / 2), "wall")
box((D + 0.1, W + 0.1, 0.4), (0, 0, 0.2), "plinth")
bm = bmesh.new()
h = 4.0
vs = [bm.verts.new(p) for p in [(-D / 2 - 0.7, -W / 2 - 0.5, H - 0.35), (D / 2 + 0.7, -W / 2 - 0.5, H - 0.35), (0, -W / 2 - 0.5, H + h), (-D / 2 - 0.7, W / 2 + 0.5, H - 0.35), (D / 2 + 0.7, W / 2 + 0.5, H - 0.35), (0, W / 2 + 0.5, H + h)]]
for f in [(1, 4, 5, 2), (0, 2, 5, 3)]:
    bm.faces.new([vs[i] for i in f])
bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.22)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj("roof", bm, "roof")
bm = bmesh.new()
for y in (-W / 2, W / 2):
    bm.faces.new([bm.verts.new(p) for p in [(-D / 2, y, H), (D / 2, y, H), (0, y, H + h - 0.5)]])
bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.1)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj("gable", bm, "wall")
for y in (-3.6, 3.4):
    box((0.1, 2.0, 1.5), (D / 2, y, 1.9), "frame")
    box((0.14, 1.8, 1.3), (D / 2, y, 1.9), "window")
box((0.14, 1.2, 2.2), (D / 2, 0, 1.2), "door")
box((1.8, 2.4, 0.15), (D / 2 + 0.9, 0, 2.8), "roof")
box((1.7, 2.2, 0.25), (D / 2 + 0.85, 0, 0.12), "concrete")
for s in (1, -1):
    cyl(0.07, 2.6, (D / 2 + 1.6, s * 1.0, 1.45), "wood", n=8)
    box((1.4, 0.14, 1.3), (0, s * (W / 2 + 0.02), 4.6), "window")
    box((2.2, 0.14, 1.3), (0, s * (W / 2 + 0.02), 1.9), "window")
box((0.8, 0.8, 1.8), (-1.6, 2.4, H + 3.2), "plinth")
finish("dom")

# biurowiec
W, D, fl, FH = 22, 18, 9, 3.7
H = fl * FH + 1.4
box((D, W, H), (0, 0, H / 2), "curtain")
box((D + 0.5, W + 0.5, 0.5), (0, 0, 4.1), "white")
for f in range(1, fl + 1):
    box((D + 0.22, W + 0.22, 0.5), (0, 0, 1.4 + f * FH), "white")
for i in range(12):
    y = -W / 2 + i * W / 11
    for s in (1, -1):
        box((0.2, 0.09, H), (s * (D / 2 + 0.05), y, H / 2), "mullion")
for i in range(10):
    x = -D / 2 + i * D / 9
    for s in (1, -1):
        box((0.09, 0.2, H), (x, s * (W / 2 + 0.05), H / 2), "mullion")
box((D + 0.4, W + 0.4, 1.2), (0, 0, H + 0.2), "white")
box((8, 10, 2.6), (0, 0, H + 1.6), "flat")
box((3, 7, 0.3), (D / 2 + 1.5, 0, 3.6), "white")
for s in (1, -1):
    cyl(0.14, 3.5, (D / 2 + 2.6, s * 3, 1.75), "steel", n=10)
finish("biurowiec")

# market
box((26, 38, 5.6), (0, 0, 2.8), "white")
box((26.3, 38.3, 0.9), (0, 0, 5.4), "sign")
box((0.2, 20, 3.2), (13.02, -4, 1.9), "curtain")
for i in range(9):
    box((0.3, 0.1, 3.2), (13.05, -14 + i * 2.5, 1.9), "mullion")
box((3.5, 22, 0.35), (14.6, -4, 3.9), "flat")
box((0.4, 9, 2.2), (13.2, 10, 5.6), "sign", 0.05)
box((0.1, 7, 0.9), (13.45, 10, 5.6), "white")
for i in range(4):
    box((2.4, 2.4, 1.3), (-4 + (i % 2) * 7, -12 + i * 7, 6.2), "steel", 0.05)
finish("market")

# stacja paliw: wiata i pawilon
box((9, 18, 0.9), (4, 0, 5.4), "white", 0.08)
box((9.1, 18.1, 0.35), (4, 0, 5.3), "sign")
for x, y in ((2, -6), (2, 0), (2, 6), (6, -6), (6, 0), (6, 6)):
    cyl(0.18, 5, (x, y, 2.5), "steel", n=10)
for y in (-6, 0, 6):
    box((5.6, 1.1, 0.2), (4, y, 0.1), "concrete", 0.04)
    for x in (3.1, 4.9):
        box((0.9, 0.55, 1.8), (x, y, 1.1), "white", 0.05)
        box((0.6, 0.6, 0.4), (x, y, 1.55), "black")
box((6, 14, 3.6), (-6, 0, 1.8), "white")
box((0.1, 11, 2.4), (-2.98, 0, 1.5), "curtain")
box((6.3, 14.3, 0.7), (-6, 0, 3.6), "sign")
box((0.5, 1.8, 7), (11, 11, 3.5), "white", 0.06)
box((0.55, 1.85, 1.6), (11, 11, 6), "sign", 0.06)
finish("stacja")

# hala
box((24, 44, 8.5), (0, 0, 4.25), "wall")
box((24.2, 44.2, 1.2), (0, 0, 0.6), "plinth")
box((24.4, 44.4, 0.5), (0, 0, 8.6), "poster")
for i in range(6):
    y = -17.5 + i * 7
    box((0.15, 3.6, 4), (12.05, y, 2.6), "steel")
    box((0.6, 4.2, 0.3), (12.3, y, 4.9), "black")
    box((0.1, 4.4, 1), (12.05, y, 7), "window")
finish("hala")

# kościół
box((22, 10, 9), (-3, 0, 4.5), "wall")
bm = bmesh.new()
vs = [bm.verts.new(p) for p in [(-14.3, -5.5, 8.8), (8, -5.5, 8.8), (-14.3, 0, 15), (8, 0, 15), (-14.3, 5.5, 8.8), (8, 5.5, 8.8)]]
for f in [(0, 1, 3, 2), (2, 3, 5, 4), (0, 2, 4), (1, 5, 3), (0, 4, 5, 1)]:
    bm.faces.new([vs[i] for i in f])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj("roof", bm, "roof")
box((6, 6, 20), (9.5, 0, 10), "wall")
box((6.5, 6.5, 0.5), (9.5, 0, 20), "frame")
cyl(4.4, 11, (9.5, 0, 25.7), "flat", n=4, r2=0.05, smooth=False)
box((0.16, 0.16, 2.2), (9.5, 0, 32), "yellow")
box((0.16, 1.2, 0.16), (9.5, 0, 32.4), "yellow")
box((0.2, 2.2, 3.6), (12.5, 0, 1.8), "door")
for z in (9, 15.5):
    box((0.2, 1.3, 2.6), (12.5, 0, z), "window")
for i in range(5):
    for s in (1, -1):
        box((1.3, 0.2, 4.6), (-11.5 + i * 4, s * 5.02, 4.8), "window")
finish("kosciol")


# ---------------------------------------------------------------- zieleń
def blob(r, loc, seed, sq=0.85, sub=2, mat="leaf"):
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts:
        k = 1 + rnd.uniform(-0.16, 0.13)
        v.co = (v.co.x * k + loc[0], v.co.y * k + loc[1], v.co.z * k * sq + loc[2])
    o = obj("blob", bm, mat)
    shade(o, 180)


def tree(name, seed, h, crown, trunk="bark"):
    rnd = random.Random(seed)
    cyl(0.2, h, (0, 0, h / 2), trunk, n=8, r2=0.11)
    for i in range(3):
        a = i * 2.1 + seed
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, segments=6, radius1=0.09, radius2=0.04, depth=1.9)
        for v in bm.verts:
            x, y, z = v.co
            z += 0.9
            v.co = (x + math.cos(a) * z * 0.7, y + math.sin(a) * z * 0.7, z * 0.75 + h * 0.62)
        obj("branch", bm, trunk)
    for i, (r, dx, dy, dz) in enumerate(crown):
        blob(r, (dx, dy, dz), seed * 10 + i)
    finish(name)


tree("drzewo1", 1, 4.2, [(2.0, 0, 0, 5.8), (1.5, 1.3, 0.5, 5.0), (1.45, -1.1, 0.9, 5.1), (1.4, 0.1, -1.3, 4.9), (1.25, 0.4, 0.4, 7.1)])
tree("drzewo2", 2, 5.0, [(1.7, 0, 0, 6.2), (1.5, 0.7, -0.5, 7.6), (1.3, -0.8, 0.5, 7.2), (1.1, 0, 0.1, 8.9), (1.2, 0.8, 0.9, 5.6)])
tree("brzoza", 3, 6.0, [(1.2, 0.2, 0, 6.2), (1.1, -0.5, 0.4, 7.2), (0.95, 0.4, -0.3, 8.2), (0.7, 0, 0, 9.2), (0.9, 0.6, 0.5, 5.3)], "birch")
cyl(0.17, 1.6, (0, 0, 0.8), "bark", n=8)
for i in range(6):
    z = 1.0 + i * 1.3
    o = cyl(2.0 - i * 0.29, 2.3, (0, 0, z + 1.1), "leaf", n=11, r2=0.05 + (0.35 - i * 0.05 if i < 5 else 0), smooth=False)
    rnd = random.Random(i)
    for v in o.data.vertices:
        v.co.x += rnd.uniform(-0.09, 0.09)
        v.co.y += rnd.uniform(-0.09, 0.09)
finish("swierk")
for i, (r, x, y, z) in enumerate([(0.75, 0, 0, 0.5), (0.6, 0.6, 0.2, 0.4), (0.55, -0.5, 0.35, 0.4), (0.5, 0, -0.55, 0.35)]):
    blob(r, (x, y, z), 40 + i, 0.8, 2)
finish("krzew")

# ---------------------------------------------------------------- infrastruktura
cyl(0.1, 9, (0, 0, 4.5), "steel", n=10, r2=0.06)
cyl(0.2, 0.6, (0, 0, 0.3), "steel", n=10)
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.055, radius2=0.045, depth=2.4)
for v in bm.verts:
    x, y, z = v.co
    v.co = (z + 1.1, y, 9 + x + (z + 1.2) * 0.1)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj("arm", bm, "steel")
box((0.95, 0.32, 0.12), (2.5, 0, 9.22), "steel", 0.03)
box((0.75, 0.24, 0.04), (2.52, 0, 9.14), "lampglass")
finish("latarnia")

for i in range(3):
    box((0.16, 0.16, 4.2), (0, -4 + i * 4, 2.1), "steel")
for i in range(2):
    y = -2 + i * 4
    box((0.12, 3.84, 0.6), (0, y, 0.3), "concrete")
    for k in range(4):
        box((0.12, 3.84, 0.56), (0, y, 0.92 + k * 0.6), "noise", 0.02)
    box((0.04, 3.84, 0.9), (0, y, 3.55), "clear")
finish("ekran")

for s in (1, -1):
    box((0.25, 0.25, 4), (-0.15, s * 2.2, 2), "steel")
box((0.25, 7, 3.4), (0, 0, 5.4), "steel", 0.04)
box((0.04, 6.6, 3), (0.14, 0, 5.4), "poster")
box((0.05, 3.2, 0.5), (0.15, -1.2, 6.1), "white")
box((0.05, 2.2, 0.28), (0.15, -1.7, 5.4), "yellow")
finish("billboard")

for s in (1, -1):
    box((0.45, 0.08, 0.42), (0, s * 0.75, 0.21), "black")
for i in range(3):
    box((0.12, 1.9, 0.04), (-0.15 + i * 0.15, 0, 0.45), "wood")
for i in range(2):
    box((0.04, 1.9, 0.12), (-0.24, 0, 0.62 + i * 0.17), "wood")
finish("lawka")

# przystanek
box((1.7, 4.2, 0.12), (0, 0, 2.55), "steel", 0.03)
for s in (1, -1):
    box((1.3, 0.05, 2.1), (0, s * 2.0, 1.3), "clear")
    box((0.09, 0.09, 2.5), (-0.75, s * 2.0, 1.25), "steel")
box((0.05, 4.0, 2.1), (-0.75, 0, 1.3), "clear")
box((0.45, 3, 0.07), (-0.4, 0, 0.5), "wood")
cyl(0.04, 3, (1.2, 2.9, 1.5), "steel", n=8)
box((0.05, 0.6, 0.6), (1.2, 2.9, 2.8), "poster", 0.02)
finish("przystanek")

# wiatrak energetyczny
cyl(1.5, 48, (0, 0, 24), "white", n=16, r2=0.8)
box((5.5, 2, 2), (0.6, 0, 48.6), "white", 0.4, 2)
cyl(0.9, 1.6, (3.8, 0, 48.6), "white", "x", 12, r2=0.3)
for k in range(3):
    a = math.radians(90 + k * 120)
    bm = bmesh.new()
    pts = [(0, -0.4), (0.0, 0.5), (4, 1.0), (22, 0.12), (22, -0.12), (4, -0.7)]
    f = bm.faces.new([bm.verts.new((3.9, u * math.cos(a) - v * math.sin(a), 48.6 + u * math.sin(a) + v * math.cos(a))) for u, v in pts])
    bmesh.ops.solidify(bm, geom=[f], thickness=0.25)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj("blade", bm, "white")
finish("wiatrak")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True, export_texcoords=False, export_animations=False, export_cameras=False, export_lights=False)
print("zapisano", OUT, os.path.getsize(OUT) // 1024, "kB")
