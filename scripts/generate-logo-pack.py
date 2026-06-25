#!/usr/bin/env python3
"""Generate the CAIP Analytics logo/favicon pack from src/assets/newLogo.png.

- Crops the source to its content (alpha) bounding box.
- Produces transparent tab favicons + the in-app logo.
- Produces white-background touch/app icons (iOS renders transparency as black).
- Writes a web manifest.

Run: python scripts/generate-logo-pack.py
"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src", "assets", "newLogo.png")
ASSETS = os.path.join(ROOT, "src", "assets")
PUBLIC = os.path.join(ROOT, "public")

BRAND = "#0065F8"
WHITE = (255, 255, 255, 255)

# 1) Load + crop to content
im = Image.open(SRC).convert("RGBA")
bbox = im.getbbox()
cropped = im.crop(bbox)
# Save the cropped master back over newLogo.png (removes all empty space).
cropped.save(SRC)
print(f"Cropped {im.size} -> {cropped.size}")


def square(logo, size, pad_frac=0.06, bg=None):
    """Center `logo` on a square `size`x`size` canvas with padding, preserving aspect."""
    canvas = Image.new("RGBA", (size, size), bg if bg else (0, 0, 0, 0))
    avail = int(size * (1 - 2 * pad_frac))
    w, h = logo.size
    scale = min(avail / w, avail / h)
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    resized = logo.resize((nw, nh), Image.LANCZOS)
    canvas.paste(resized, ((size - nw) // 2, (size - nh) // 2), resized)
    return canvas


def save_png(img, path):
    img.save(path, "PNG")
    print("wrote", os.path.relpath(path, ROOT))


# 2) Transparent tab favicons + in-app logo
save_png(square(cropped, 512, 0.06), os.path.join(ASSETS, "logo.png"))
save_png(square(cropped, 16, 0.03), os.path.join(PUBLIC, "favicon-16x16.png"))
save_png(square(cropped, 32, 0.04), os.path.join(PUBLIC, "favicon-32x32.png"))

# 3) Multi-resolution .ico (16/32/48), transparent — public + bundled asset
ico_master = square(cropped, 256, 0.04)
for ico_path in (os.path.join(PUBLIC, "favicon.ico"), os.path.join(ASSETS, "favicon.ico")):
    ico_master.save(ico_path, sizes=[(16, 16), (32, 32), (48, 48)])
    print("wrote", os.path.relpath(ico_path, ROOT))

# 4) White-background touch / app icons
save_png(square(cropped, 180, 0.12, bg=WHITE), os.path.join(PUBLIC, "apple-touch-icon.png"))
save_png(square(cropped, 192, 0.12, bg=WHITE), os.path.join(PUBLIC, "android-chrome-192x192.png"))
save_png(square(cropped, 512, 0.12, bg=WHITE), os.path.join(PUBLIC, "android-chrome-512x512.png"))
# Maskable needs a larger safe-zone, so more padding.
save_png(square(cropped, 512, 0.22, bg=WHITE), os.path.join(PUBLIC, "maskable-icon-512x512.png"))

# 5) Web manifest
manifest = """{
  "name": "CAIP Analytics",
  "short_name": "CAIP",
  "description": "Free data analytics to help you improve capacity and access in primary care",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "%s",
  "icons": [
    { "src": "/android-chrome-192x192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/android-chrome-512x512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/maskable-icon-512x512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
""" % BRAND
with open(os.path.join(PUBLIC, "site.webmanifest"), "w", encoding="utf-8") as f:
    f.write(manifest)
print("wrote public/site.webmanifest")
print("done.")
