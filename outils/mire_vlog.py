"""Cree l'image d'exemple de l'editeur de LUT (web/demo_vlog.jpg).

Une scene neutre calculee (nature morte de spheres sur fond gris, soleil + ciel) et une mire
(24 couleurs de reference, gamme de gris en diaphragmes, degrades), encodee en V-Log / V-Gamut
comme le sortirait la camera : la LUT s'applique donc exactement comme sur une vraie video V-Log.

    python outils/mire_vlog.py
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "demo_vlog.jpg")

# ------------------------------------------------------------------ couleurs
def srgb_to_lin(c):
    c = np.asarray(c, np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


REC709_TO_VGAMUT = np.linalg.inv(np.array([
    [1.8065758837249335, -0.6956972740836971, -0.1108786096412367],
    [-0.17009034310239982, 1.3059552160953636, -0.13586487299296376],
    [-0.025205784016640316, -0.15446832936057373, 1.179674113377214]]))


def vlog_encode(lin):
    lin = np.maximum(lin, -0.0)
    return np.where(lin < 0.01, 5.6 * lin + 0.125, 0.241514 * np.log10(lin + 0.00873) + 0.598206)


# ColorChecker 24 (valeurs sRGB D65 de reference)
CHECKER = [(115, 82, 68), (194, 150, 130), (98, 122, 157), (87, 108, 67), (133, 128, 177), (103, 189, 170),
           (214, 126, 44), (80, 91, 166), (193, 90, 99), (94, 60, 108), (157, 188, 64), (224, 163, 46),
           (56, 61, 150), (70, 148, 73), (175, 54, 60), (231, 199, 31), (187, 86, 149), (8, 133, 161),
           (243, 243, 242), (200, 200, 200), (160, 160, 160), (122, 122, 121), (85, 85, 85), (52, 52, 52)]

# ------------------------------------------------------------------ scene calculee (lancer de rayons)
def render_scene(w, h, spp_shadow=24, seed=1):
    rng = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    fov = np.radians(36)
    aspect = w / h
    px = (2 * (xs + 0.5) / w - 1) * np.tan(fov / 2) * aspect
    py = (1 - 2 * (ys + 0.5) / h) * np.tan(fov / 2)
    cam = np.array([0.0, 1.35, -6.2])
    tgt = np.array([0.0, 0.55, 0.0])
    fwd = tgt - cam; fwd /= np.linalg.norm(fwd)
    right = np.cross([0, 1, 0], fwd); right /= np.linalg.norm(right)
    up = np.cross(fwd, right)
    d = fwd[None, None] + px[..., None] * right + py[..., None] * up
    d /= np.linalg.norm(d, axis=-1, keepdims=True)

    # spheres : (centre, rayon, albedo lineaire, brillance)
    lin = lambda rgb: srgb_to_lin(rgb)
    spheres = [
        ((-2.35, 0.55, 0.9), 0.55, lin((238, 238, 236)), 0.6),   # blanc
        ((-1.2, 0.55, 0.35), 0.55, np.array([0.18] * 3), 0.6),   # gris 18 %
        ((0.0, 0.62, 0.0), 0.62, lin((205, 160, 135)), 0.35),    # ton chair
        ((1.25, 0.55, 0.45), 0.55, np.array([0.03] * 3), 0.9),   # noir brillant
        ((2.4, 0.5, 1.1), 0.5, lin((70, 148, 73)), 0.5),         # vert
        ((-0.6, 0.32, -1.15), 0.32, lin((175, 54, 60)), 0.5),    # rouge
        ((0.65, 0.3, -1.2), 0.3, lin((56, 61, 150)), 0.5),       # bleu
        ((1.75, 0.28, -0.75), 0.28, lin((231, 199, 31)), 0.5),   # jaune
    ]
    sun_dir = np.array([-0.55, 0.62, -0.56]); sun_dir /= np.linalg.norm(sun_dir)
    sun_col = np.array([1.0, 0.97, 0.92]) * 3.2           # lumiere directe
    sky_col = np.array([0.50, 0.56, 0.66]) * 0.55          # ciel diffus (un peu bleu)

    def hit_spheres(o, dd):
        best = np.full(dd.shape[:-1], np.inf); idx = np.full(dd.shape[:-1], -1)
        for k, (c, r, _, _) in enumerate(spheres):
            oc = o - np.array(c)
            b = np.sum(oc * dd, -1); cc = np.sum(oc * oc, -1) - r * r
            disc = b * b - cc
            t = -b - np.sqrt(np.maximum(disc, 0))
            ok = (disc > 0) & (t > 1e-4) & (t < best)
            best = np.where(ok, t, best); idx = np.where(ok, k, idx)
        return best, idx

    o = np.broadcast_to(cam, d.shape)
    ts, si = hit_spheres(o, d)
    # sol y=0 et fond z=6 relies par une courbe (cyclo) : on approxime par un sol + un mur
    t_floor = np.where(d[..., 1] < -1e-6, -cam[1] / d[..., 1], np.inf)
    t_wall = np.where(d[..., 2] > 1e-6, (6.0 - cam[2]) / d[..., 2], np.inf)
    t_bg = np.minimum(t_floor, t_wall)
    is_sphere = ts < t_bg
    t = np.where(is_sphere, ts, t_bg)
    p = cam + d * t[..., None]
    n = np.zeros_like(p)
    alb = np.zeros_like(p)
    gloss = np.zeros(p.shape[:-1])
    for k, (c, r, a, g) in enumerate(spheres):
        m = is_sphere & (si == k)
        n[m] = (p[m] - np.array(c)) / r
        alb[m] = a; gloss[m] = g
    floor = ~is_sphere & (t_floor <= t_wall)
    wall = ~is_sphere & ~floor
    n[floor] = (0, 1, 0); n[wall] = (0, 1, 0)   # fond « cyclo » : le mur est eclaire comme le sol (pas d'arete visible)
    # fond gris neutre, un peu plus clair en haut (lumiere qui tombe)
    alb[floor] = 0.32
    alb[wall] = 0.32
    # degrade doux vers le haut du fond (le cyclo s'eloigne de la lumiere)
    yy = np.clip((p[..., 1]) / 4.0, 0, 1)
    alb[wall] *= (1 - 0.45 * yy[wall])[:, None]
    # ombres douces : echantillons du disque solaire
    shadow = np.zeros(p.shape[:-1])
    po = p + n * 1e-3
    for _ in range(spp_shadow):
        j = sun_dir + rng.normal(0, 0.045, 3)
        j /= np.linalg.norm(j)
        tt, _ = hit_spheres(po, np.broadcast_to(j, p.shape))
        shadow += np.isfinite(tt)
    vis = 1 - shadow / spp_shadow
    ndl = np.clip(np.sum(n * sun_dir, -1), 0, None)
    # occultation ambiante analytique par les spheres
    ao = np.ones(p.shape[:-1])
    for c, r, _, _ in spheres:
        v = np.array(c) - p
        dist = np.linalg.norm(v, axis=-1) + 1e-6
        cosv = np.clip(np.sum(n * v, -1) / dist, 0, 1)
        ao *= 1 - np.clip((r / dist) ** 2 * cosv, 0, 0.95)
    sky_fac = 0.5 + 0.5 * n[..., 1]
    diffuse = alb * (sun_col * (ndl * vis)[..., None] + sky_col * (sky_fac * ao)[..., None] + 0.08 * ao[..., None])
    # reflets speculaires (pour voir la facon dont la LUT garde les hautes lumieres)
    hv = sun_dir - d; hv /= np.linalg.norm(hv, axis=-1, keepdims=True)
    spec = np.clip(np.sum(n * hv, -1), 0, None) ** 180 * gloss * vis * 14.0
    img = diffuse + spec[..., None] * np.array([1.0, 0.98, 0.95])
    # vignetage optique leger
    rr = ((xs / w - 0.5) ** 2 + (ys / h - 0.5) ** 2)
    img *= (1 - 0.35 * rr)[..., None]
    return img


# ------------------------------------------------------------------ composition
def build():
    img = np.zeros((H, W, 3))
    img[:] = 0.005   # fond sombre neutre
    SW = 1240
    scene = render_scene(SW, 780)
    img[40:820, 40:40 + SW] = scene
    # mire 24 couleurs (eclairage uniforme, gris moyen = 0.18)
    x0, y0, cw, gap = 40 + SW + 40, 40, 86, 9
    for i, c in enumerate(CHECKER):
        r, q = divmod(i, 6)
        x = x0 + q * (cw + gap); y = y0 + r * (cw + gap)
        img[y:y + cw, x:x + cw] = srgb_to_lin(c) * (0.18 / srgb_to_lin((122, 122, 121))[0])
    # echelle de gris en diaphragmes (-6 a +6 IL autour du gris 18 %)
    sy, sh = 860, 110
    steps = np.arange(-6, 7)
    sw = (W - 80) / len(steps)
    for k, ev in enumerate(steps):
        x = int(40 + k * sw)
        img[sy:sy + sh, x:int(x + sw) - 4] = 0.18 * 2.0 ** ev
    # degrade continu et balayage de teintes
    gx0, gx1 = x0, W - 40
    gy = y0 + 4 * (cw + gap) + 14
    gx1 = x0 + 6 * (cw + gap) - gap
    tt = np.linspace(0, 1, gx1 - gx0)
    img[gy:gy + 60, gx0:gx1] = (0.0015 * (2 ** (tt * 12)))[None, :, None]   # du noir au blanc sur 12 IL
    hue = tt * 6
    rgb = np.stack([np.clip(np.abs(hue - 3) - 1, 0, 1), np.clip(2 - np.abs(hue - 2), 0, 1), np.clip(2 - np.abs(hue - 4), 0, 1)], -1)
    img[gy + 74:gy + 134, gx0:gx1] = (rgb * 0.5 + 0.03)[None]
    # tons chair (du plus clair au plus fonce)
    SK = [(246, 226, 208), (234, 200, 170), (214, 170, 132), (175, 128, 92), (128, 88, 60), (86, 58, 42)]
    ky = gy + 180
    for i, c in enumerate(SK):
        x = x0 + i * (cw + gap)
        img[ky:ky + 70, x:x + cw] = srgb_to_lin(c) * (0.18 / srgb_to_lin((122, 122, 121))[0])
    # encodage V-Log / V-Gamut (comme la camera)
    vg = img @ REC709_TO_VGAMUT.T
    enc = vlog_encode(np.maximum(vg, 0))
    out = Image.fromarray(np.clip(enc * 255 + 0.5, 0, 255).astype(np.uint8))
    # textes discrets
    d = ImageDraw.Draw(out)
    try:
        f = ImageFont.truetype("DejaVuSans.ttf", 22)
        fs = ImageFont.truetype("DejaVuSans.ttf", 18)
    except OSError:
        f = fs = ImageFont.load_default()
    for k, ev in enumerate(steps):
        x = int(40 + k * sw)
        lab = "0" if ev == 0 else "%+d" % ev
        d.text((x + sw / 2 - 12, sy + sh + 14), lab, fill=(150, 150, 150), font=f)
    d.text((40, sy - 32), "Gamme de gris (IL autour du gris 18 %)", fill=(140, 140, 140), font=fs)
    d.text((x0, gy + 144), "Dégradé 12 IL · teintes", fill=(140, 140, 140), font=fs)
    d.text((x0, gy + 180 + 78), "Tons chair", fill=(140, 140, 140), font=fs)
    d.text((x0, 820 - 24), "Lumix Studio · image V-Log / V-Gamut", fill=(120, 120, 120), font=fs)
    out.save(OUT, quality=93, subsampling=0)
    # petite version pour le direct de la camera simulee (mode demo) : doit tenir dans un paquet UDP
    out.resize((640, 360), Image.LANCZOS).save(os.path.join(ROOT, "web", "demo_live.jpg"), quality=82)
    print("ok", OUT)


if __name__ == "__main__":
    build()
