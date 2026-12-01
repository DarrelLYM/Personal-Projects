#!/usr/bin/env python3
"""Builds data/foods.json for the calorie tracker from the source snapshots in scripts/foods/sources/.

Sources (each food keeps a tier and a source label):
  hpb.json            HPB Singapore Food Insights Database (SG FoodID). Official ("o").
  mcdonalds-sg.json   McDonald's Singapore nutrition facts (mcdonalds.com.sg). Official ("o").
  yakun-drinks.json   Ya Kun Nutrition Information Panel (per 100ml). Official ("o").
  subway-sg.json      Subway Singapore nutrition guide (Feb 2022). Official ("o").
  kfc-sg.json         KFC Singapore Nutrition & Allergen page. Official ("o").
  7eleven-sg.json     7-Eleven Singapore product pages (7-Select meals, 7Cafe drinks). Official ("o").
  liho-lihoteasg.json LiHO calorie ranges from an unofficial fan site. Estimate ("e").
  fiveguys-sg.json    Five Guys Singapore official guide (components; standard items built from them). Official ("o").
  texaschicken-my.json Texas Chicken Malaysia official sheet. Not stated to apply to Singapore, so Estimate ("e").
  gyg-au.json         Guzman y Gomez Australia official guide. Not stated to apply to Singapore, so Estimate ("e").
  estimates.json      Chains with no published data. Estimate ("e").

Run:  python3 scripts/foods/build.py
"""
import json, os, re, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "sources")
OUT = os.path.join(HERE, "..", "..", "data", "foods.json")

def load(name):
    with open(os.path.join(SRC, name), encoding="utf-8") as f:
        return json.load(f)

def num(v):
    if v is None or v == -1 or v == "":
        return None
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return None if v < 0 else v

def r0(v): return None if v is None else int(round(v))
def r1(v): return None if v is None else round(v, 1)

CATEGORY = {
    "Grains and staples": "Rice, noodles & bread", "Meat and alternatives": "Meat", "Poultry": "Poultry",
    "Fish and seafood": "Seafood", "Dairy and eggs": "Dairy & eggs", "Nuts and legumes": "Nuts & beans",
    "Vegetables": "Vegetables", "Fruit": "Fruit", "Oils, seasonings and condiments": "Sauces & oils",
    "Snacks": "Snacks", "Desserts": "Desserts", "Sugar and confectionery": "Sweets", "Miscellaneous": "Others",
    "Mixed": "Mixed dishes", "Beverages": "Drinks",
}
ORDER = ["Restaurants", "Rice, noodles & bread", "Mixed dishes", "Poultry", "Meat", "Seafood", "Vegetables", "Drinks",
         "Snacks", "Desserts", "Fruit", "Dairy & eggs", "Nuts & beans", "Sweets", "Sauces & oils", "Others"]
BREAKFAST = re.compile(r"prata|thosai|dosa|porridge|congee|chee cheong|chwee|kaya|toast|you tiao|carrot cake|lor mee|"
                       r"bee hoon|nasi lemak|mee siam|mee rebus|popiah|soon kueh|png kueh|bread|bun\b|muffin|hotcake|"
                       r"pancake|egg|oat|cereal|idli|appam|putu|breakfast|bagel|croissant|hash ?brown", re.I)
RAW = re.compile(r"\b(uncooked|raw|flour|dried|powder|concentrate)\b", re.I)

PORTION = re.compile(r"([\d.]+)\s*([A-Za-z][A-Za-z ]*?)\(s\)\s*=\s*([\d.]+)\s*(g|ml)", re.I)

def portion_label(qty, unit, amount, u):
    q = float(qty)
    qs = ("%g" % q)
    word = unit.strip()
    if q != 1 and not word.endswith("s"):
        word += "s"
    return f"{qs} {word} ({'%g' % float(amount)}{u.lower()})"

def parse_portions(text):
    return [(portion_label(*m.groups()), float(m.group(3))) for m in PORTION.finditer(text or "")]

items = []
counts = {}

# ---------- HPB SG FoodID ----------
hpb = load("hpb.json")
# A few SG FoodID records contradict themselves; each fix below is explained in the food's source note.
#  - "kj": the energy figure is in kilojoules (it equals ~4.18 x the energy of its own protein/carbs/fat), so convert.
#  - "macros": the energy figure doesn't match its own nutrients at all; use the energy worked out from them.
#  - "drop": the record's nutrients are unusable (e.g. 0.08 g carbs for a 130 g slice of melon).
HPB_FIXES = {"F14070006": "kj", "F03050014": "kj", "F06100048": "macros", "F04010015": "drop"}
for d in hpb["foods"]:
    n = d.get("calc") or {}
    kcal = num(n.get("energy"))
    if kcal is None or not d.get("name"):
        continue
    fix = HPB_FIXES.get(d.get("crId"))
    if fix == "drop":
        continue
    fix_note = ""
    if fix == "kj":
        fix_note = f"HPB lists energy as {'%g' % kcal}, which is kilojoules; shown in kcal"
        kcal = kcal / 4.184
    elif fix == "macros":
        calc = 4 * num(n.get("protein") or 0) + 4 * num(n.get("carbohydrate") or 0) + 9 * num(n.get("fat") or 0)
        fix_note = f"HPB's listed energy ({'%g' % kcal}) doesn't match its own protein, carbs and fat; using the {round(calc)} kcal worked out from them"
        kcal = calc
    l1 = d.get("l1Category") or ""
    cat = CATEGORY.get(l1, "Others")
    l2 = d.get("l2Category") or ""
    portions = parse_portions(d.get("defaultPortion"))
    serving = portions[0][0] if portions else (f"{'%g' % d['defaultWeight']}g" if d.get("defaultWeight") else "1 serving")
    grams = d.get("defaultWeight") or (portions[0][1] if portions else 0)
    alt = [[lbl, g] for lbl, g in parse_portions(d.get("alternativePortions")) if lbl != serving]
    name = d["name"].strip()
    name = name[0].upper() + name[1:]
    if cat == "Drinks":
        kind = "alcohol" if d.get("groupName", "").startswith("Alcoholic") or re.search(r"beer|wine|spirit|liqueur|soju|sake|whisk|vodka|gin\b|rum\b", name, re.I) else "drink"
    elif RAW.search(name):
        kind = ""
    elif "dishes" in l2.lower() or cat == "Mixed dishes" or "dish" in l2.lower():
        kind = "meal"
    elif cat in ("Snacks", "Desserts"):
        kind = "snack"
    else:
        kind = ""
    how = {"Lab Analysis": "Lab analysis", "NIP": "Nutrition label", "Borrowed": "From another food database", "Derived": "Calculated from recipe"}.get(d.get("sourceOfData"), d.get("sourceOfData") or "")
    note = ", ".join(x for x in [how, str(d.get("yearOfData") or ""), fix_note] if x)
    rec = {"i": "hpb-" + d["crId"], "n": name, "c": cat, "g": l2, "d": d.get("description") or "", "s": serving, "w": r1(num(grams)),
           "k": r0(kcal), "p": r1(num(n.get("protein"))), "cb": r1(num(n.get("carbohydrate"))), "f": r1(num(n.get("fat"))),
           "su": r1(num(n.get("sugar"))), "na": r0(num(n.get("sodium"))), "t": "o", "src": "hpb", "sn": note, "kd": kind}
    if kind == "meal" and BREAKFAST.search(name):
        rec["bf"] = 1
    if alt:
        rec["alt"] = alt
    items.append(rec)
counts["hpb"] = len(items)

# ---------- McDonald's Singapore ----------
mcd = load("mcdonalds-sg.json")
seen = set()
for x in mcd["items"]:
    nu = x["nutrients"]
    if "kcal" not in nu or x["name"] in seen:
        continue
    seen.add(x["name"])
    name = re.sub(r"[®™]", "", x["name"]).strip()
    low = name.lower()
    if re.search(r"sauce|dip|ketchup|dressing|syrup|sugar|creamer|butter|jam", low):
        kind = ""
    elif re.search(r"coke|sprite|fanta|frapp|coffee|latte|cappuccino|mocha|americano|tea|milo|juice|water|float|chocolate drink|milk", low) and "shake" not in low:
        kind = "drink"
    elif re.search(r"sundae|mcflurry|cone|pie|cookie|muffin \(|cake|brownie", low):
        kind = "snack"
    else:
        kind = "meal"
    slug = re.sub(r"[^a-z0-9]+", "-", low).strip("-")
    rec = {"i": "mcd-" + slug, "n": name, "b": "McDonald's", "c": "Restaurants", "g": "McDonald's", "s": "1 serving",
           "k": r0(nu.get("kcal")), "p": r1(nu.get("protein")), "cb": r1(nu.get("carbs")), "f": r1(nu.get("fat")),
           "su": r1(nu.get("sugar")), "na": r0(nu.get("sodium")), "t": "o", "src": "mcd", "sn": "As of " + (x.get("asOf") or "Dec 2023"), "kd": kind}
    if kind == "meal" and re.search(r"muffin|hotcake|breakfast|hash ?brown|scrambled|egg", low):
        rec["bf"] = 1
    items.append(rec)
counts["mcd"] = len(seen)

# ---------- Ya Kun drinks ----------
OZ_ML = {"6oz": 177, "8oz": 237, "12oz": 355, "16oz": 473, "22oz": 650}
WORDS = {"Coffee": "kopi", "Tea": "teh", "Yuan Yang": "cham kopi teh", "Ginger": "halia", "Barley": "barley", "Milo": "milo", "Horlicks": "horlicks"}
yk = load("yakun-drinks.json")
n_yk = 0
for x in yk["items"]:
    ml = OZ_ML.get(x.get("size") or "")
    if not ml:
        continue
    f = ml / 100.0
    name = x["name"].strip()
    temp = (x.get("temp") or "").lower()
    desc = " ".join(v for k, v in WORDS.items() if k in name)
    if re.search(r"\bC$", name): desc += " evaporated milk"
    if re.search(r"\bO$", name): desc += " black"
    rec = {"i": f"yk-{re.sub(r'[^a-z0-9]+', '-', name.lower())}-{x['size']}-{temp}-{x['sugarPct']}", "n": f"{name} ({x['size']}, {temp})", "b": "Ya Kun",
           "c": "Drinks", "g": "Ya Kun", "d": (desc + f" sugar % {x['sugarPct']}").strip(), "s": f"1 cup ({x['size']}, {ml}ml)", "w": ml,
           "k": r0(x["kcal"] * f), "p": r1(x.get("protein", 0) * f), "cb": r1(x.get("carbs", 0) * f), "f": r1(x.get("fat", 0) * f),
           "su": r1(x["sugar"] * f) if x.get("sugar") is not None else None, "na": None, "t": "o", "src": "yakun",
           "sn": f"Sugar {x['sugarPct']}% (Nutri-Grade {x.get('grade', '?')})", "kd": "drink"}
    items.append(rec); n_yk += 1
counts["yakun"] = n_yk

# ---------- Subway Singapore ----------
sw = load("subway-sg.json")
UNIT = {"6-inch sub": "1 sub", "breakfast 6-inch sub": "1 sub", "wrap": "1 wrap", "flatbread": "1 flatbread", "breakfast flatbread": "1 flatbread",
        "breakfast 3-inch flatbread": "1 mini flatbread", "salad": "1 salad", "toastie": "1 toastie", "soup": "1 bowl", "side": "1 serving",
        "cookie": "1 cookie", "add-on": "1 portion"}
for x in sw["items"]:
    grp = x["group"]
    if grp in ("6-inch sub", "breakfast 6-inch sub"):
        name = f"{x['name']} ({'breakfast ' if grp.startswith('breakfast') else ''}6-inch sub)"
    elif grp == "add-on":
        name = f"{x['name']} (add-on)"
    elif grp in ("side", "cookie"):
        name = x["name"] + (" cookie" if grp == "cookie" else "")
    else:
        name = f"{x['name']} ({grp})"
    kind = "" if grp == "add-on" else "snack" if grp in ("side", "cookie") else "meal"
    rec = {"i": "sw-" + re.sub(r"[^a-z0-9]+", "-", (grp + " " + x["name"]).lower()).strip("-"), "n": name, "b": "Subway", "c": "Restaurants", "g": "Subway",
           "d": "sandwich" + (" sauce" if "Sauce" in x["name"] else ""), "s": f"{UNIT[grp]} ({'%g' % x['grams']}g)", "w": x["grams"],
           "k": x["kcal"], "p": x["protein"], "cb": x["carbs"], "f": x["fat"], "su": x["sugar"], "na": x["sodium"], "t": "o", "src": "subway",
           "sn": "Feb 2022 guide" + ("; excludes sauce and cheese" if grp in ("6-inch sub", "wrap", "flatbread", "salad") else ""), "kd": kind}
    if grp == "6-inch sub":
        rec["alt"] = [["Footlong (2 × 6-inch)", x["grams"] * 2]]
    if grp.startswith("breakfast") or grp == "toastie":
        rec["bf"] = 1
    items.append(rec)
counts["subway"] = len(sw["items"])

# ---------- KFC Singapore ----------
kfc = load("kfc-sg.json")
for x in kfc["items"]:
    tab, name = x["tab"], x["name"].strip()
    g = x.get("grams")
    if tab == "Drinks":
        kind, unit = "drink", f"1 drink ({'%g' % g}ml)" if g else "1 drink"
    elif tab == "Chicken" or re.search(r"\(1pc\)|\(\d+pcs\)", name):
        kind, unit = ("snack" if re.search(r"egg tart|hash brown|bacon", name, re.I) else "meal"), f"1 serving ({'%g' % g}g)" if g else "1 serving"
    elif tab == "Bowls & Sides" and not re.search(r"bowl", name, re.I):
        kind, unit = "snack", f"1 serving ({'%g' % g}g)" if g else "1 serving"
    else:
        kind, unit = "meal", f"1 serving ({'%g' % g}g)" if g else "1 serving"
    if tab == "Chicken":
        unit = f"1 piece ({'%g' % g}g)"
    rec = {"i": "kfc-" + re.sub(r"[^a-z0-9]+", "-", (tab + " " + name).lower()).strip("-"), "n": name, "b": "KFC", "c": "Drinks" if tab == "Drinks" else "Restaurants",
           "g": "KFC", "d": "kfc " + tab.lower(), "s": unit, "w": g, "k": r0(num(x["kcal"])), "p": r1(num(x["protein"])), "cb": r1(num(x["carbs"])),
           "f": r1(num(x["fat"])), "su": r1(num(x.get("sugar"))), "na": r0(num(x.get("sodium"))), "t": "o", "src": "kfc", "sn": "Nutrition & Allergen page, Nov 2026", "kd": kind}
    if rec["k"] is None:
        continue
    if tab == "KFC Breakfast":
        rec["bf"] = 1
    items.append(rec)
counts["kfc"] = len(kfc["items"])

# ---------- 7-Eleven Singapore ----------
se = load("7eleven-sg.json")
for x in se["items"]:
    sub, name = x["sub"], x["name"].strip()
    drink = sub == "7Café"
    if drink:
        unit, w, kind = f"1 cup ({x['ml']}ml)", x["ml"], "drink"
        note = "7Café; site lists per 100ml, converted to cup size"
    else:
        g = x.get("grams")
        unit, w = (f"1 pack ({'%g' % g}g)" if g else "1 pack"), g
        kind = "meal" if sub in ("Delectable Meals", "Burgers", "Wraps", "Sandwiches") else "snack"
        note = "7-Select " + sub
    rec = {"i": "7e-" + re.sub(r"[^a-z0-9]+", "-", (sub + " " + name).lower()).strip("-"), "n": name if name.startswith("7-") else ("7-Eleven " + name if drink else name),
           "b": "7-Eleven", "c": "Drinks" if drink else "Restaurants", "g": "7-Eleven", "d": "7-eleven seven eleven 711 " + sub.lower(),
           "s": unit, "w": w, "k": r0(num(x["kcal"])), "p": r1(num(x["protein"])), "cb": r1(num(x["carbs"])), "f": r1(num(x["fat"])),
           "su": r1(num(x.get("sugar"))), "na": r0(num(x.get("sodium"))), "t": "o", "src": "7e", "sn": note, "kd": kind}
    if rec["k"] is None:
        continue
    if re.search(r"egg|omelette|sausage", name, re.I) and sub in ("Burgers", "Wraps", "Sandwiches"):
        rec["bf"] = 1
    items.append(rec)
counts["7e"] = len(se["items"])

# ---------- LiHO (unofficial ranges -> estimate, midpoint) ----------
li = load("liho-lihoteasg.json")
n_li = 0
for x in li["items"]:
    rg = x["range"].lower()
    if "zero" in rg:
        lo = hi = 0
    elif rg.startswith("under"):
        lo, hi = 0, int(re.search(r"\d+", rg).group())
    else:
        lo, hi = map(int, re.findall(r"\d+", rg)[:2])
    kcal = (lo + hi) / 2
    topping = x["category"] == "Toppings"
    name = "LiHO " + x["name"] + (" (topping)" if topping else "")
    items.append({"i": "liho-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"), "n": name, "b": "LiHO", "c": "Drinks", "g": "LiHO",
                  "d": "liho bubble tea " + x["category"].lower(), "s": ("1 serving (" + x["size"] + ")") if topping else "1 cup (regular)",
                  "k": r0(kcal), "t": "e", "src": "liho",
                  "sn": f"Listed as {x['range']} on lihoteasg.org (unofficial fan site, not LiHO); midpoint used. Sugar level not stated.",
                  "kd": "snack" if topping else "drink"})
    n_li += 1
counts["liho"] = n_li

# ---------- Five Guys Singapore (official components -> standard items) ----------
fg = load("fiveguys-sg.json")["components"]
def fg_sum(parts):
    tot = {k: 0.0 for k in ("grams", "kcal", "protein", "carbs", "fat", "sugar", "sodium")}
    for name, n in parts:
        c = fg[name]
        for k in tot: tot[k] += c[k] * n
    return tot
def fg_add(iid, name, parts, unit, kind, note, bf=False):
    t = fg_sum(parts)
    rec = {"i": "fg-" + iid, "n": name, "b": "Five Guys", "c": "Restaurants", "g": "Five Guys", "d": "five guys fiveguys burger", "s": f"{unit} ({'%g' % round(t['grams'])}g)",
           "w": round(t["grams"]), "k": r0(t["kcal"]), "p": r1(t["protein"]), "cb": r1(t["carbs"]), "f": r1(t["fat"]), "su": r1(t["sugar"]), "na": r0(t["sodium"]),
           "t": "o", "src": "fg", "sn": note, "kd": kind}
    items.append(rec)
P, B, C, BA = "Beef Burger Patty", "Burger Bun", "Cheese (1 Slice)", "Bacon (2 pieces)"
built = "Built from Five Guys Singapore's official values for each part; add toppings separately"
for nm, extra in [("Hamburger", []), ("Cheeseburger", [(C, 2)]), ("Bacon Burger", [(BA, 1)]), ("Bacon Cheeseburger", [(C, 2), (BA, 1)])]:
    fg_add(nm.lower().replace(" ", "-"), nm, [(P, 2), (B, 1)] + extra, "1 burger, 2 patties", "meal", built)
    fg_add("little-" + nm.lower().replace(" ", "-"), "Little " + nm, [(P, 1), (B, 1)] + [(x, 1 if x == BA else 1) for x, n in extra], "1 burger, 1 patty", "meal", built)
for nm, extra in [("Hot Dog", []), ("Cheese Dog", [(C, 1)]), ("Bacon Dog", [(BA, 1)]), ("Bacon Cheese Dog", [(C, 1), (BA, 1)])]:
    fg_add(nm.lower().replace(" ", "-"), nm, [("Hot Dog", 1), ("Hot Dog Bun", 1)] + extra, "1 hot dog", "meal", built)
for size, key in [("Little", "Little FRIES"), ("Regular", "Reg FRIES"), ("Large", "Large FRIES")]:
    fg_add("fries-" + size.lower(), f"Five Guys Fries ({size})", [(key, 1)], "1 serving", "snack", "Cooked in peanut oil; Cajun seasoning extra")
MIX = ["Banana", "Biscoff® Crumble", "Chocolate", "Coffee", "Oreo® Cookie Pieces", "Peach Crumble", "Peanut Butter", "Salted Caramel", "Strawberry"]
fg_add("milkshake", "Five Guys Milkshake (plain)", [("Five Guys Milkshake Base", 1)], "1 shake", "drink", "Milkshake base; mix-ins and whipped cream extra")
for mx in MIX:
    fg_add("milkshake-" + re.sub(r"[^a-z]+", "-", mx.lower()).strip("-"), f"Five Guys {mx.replace('®', '')} Milkshake", [("Five Guys Milkshake Base", 1), (mx, 1)], "1 shake", "drink", "Milkshake base + one mix-in; whipped cream extra")
SKIP = {"Beef Burger Patty", "Burger Bun", "Hot Dog", "Hot Dog Bun", "Little FRIES", "Reg FRIES", "Large FRIES", "Five Guys Milkshake Base"}
for nm, c in fg.items():
    if nm in SKIP: continue
    label = nm.replace("®", "")
    fg_add("addon-" + re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-"), f"Five Guys {label} (add-on)", [(nm, 1)], "1 portion", "", "Add to a burger, hot dog, fries or shake")
counts["fg"] = sum(1 for it in items if it["src"] == "fg")

# ---------- Texas Chicken (Malaysia official figures) ----------
tx = load("texaschicken-my.json")
for x in tx["items"]:
    sec, name = x["section"], x["name"].strip()
    drink = sec == "Beverages"
    kind = "drink" if drink else "snack" if sec in ("Side", "Dipping Sauce") else "meal"
    unit = f"1 {'drink' if drink else 'piece' if sec == 'Chicken' and not re.search(r'\dpc', name) else 'serving'} ({'%g' % x['grams']}{'ml' if drink else 'g'})"
    rec = {"i": "tx-" + re.sub(r"[^a-z0-9]+", "-", (sec + " " + name).lower()).strip("-"), "n": ("Texas Chicken " + name).replace("Texas Chicken Chicken ", "Texas Chicken "), "b": "Texas Chicken", "c": "Drinks" if drink else "Restaurants",
           "g": "Texas Chicken", "d": "texas chicken " + sec.lower(), "s": unit, "w": x["grams"], "k": r0(x["kcal"]), "p": r1(x["protein"]), "cb": r1(x["carbs"]), "f": r1(x["fat"]),
           "su": r1(x["sugar"]), "na": r0(x["sodium"]), "t": "e", "src": "tx", "sn": "Based on Texas Chicken Malaysia's official figures; not confirmed for Singapore", "kd": kind}
    if sec == "Breakfast": rec["bf"] = 1
    items.append(rec)
counts["tx"] = len(tx["items"])

# ---------- Guzman y Gomez (Australia official figures) ----------
gy = load("gyg-au.json")
def gyg_sec(sec):
    sec = re.sub(r"\s*\(CONT\.?\)", "", sec).strip()
    sec = {"EXTRAS - REG BURRITOS, BOWLS & SALADS": "Extra for burrito/bowl/salad", "EXTRAS - MINIS": "Extra for minis", "EXTRAS - BREKKIE": "Brekkie extra",
           "CORN CHIPS WITH SALSA, QUESO OR GUACAMOLE": "Corn chips", "HARD TACOS (1 TACO)": "Hard taco", "SOFT FLOUR TACOS (1 TACO)": "Soft taco"}.get(sec, sec)
    return sec[0] + sec[1:].lower() if sec.isupper() else sec
for x in gy["items"]:
    sec = gyg_sec(x["section"]); name = x["name"].strip()
    full = name if sec.lower().split()[0] in name.lower() else f"{sec} – {name}"
    full = full.replace("g’s", "G’s").replace("Little g", "Little G")
    snack = re.search(r"extra|side|sauce|dessert|churro|fries|chips|toast", sec, re.I)
    rec = {"i": "gyg-" + re.sub(r"[^a-z0-9]+", "-", (sec + " " + name).lower()).strip("-"), "n": "GYG " + full, "b": "Guzman y Gomez", "c": "Restaurants", "g": "Guzman y Gomez",
           "d": "gyg guzman y gomez mexican " + sec.lower(), "s": f"1 serving ({'%g' % x['grams']}g)", "w": x["grams"], "k": r0(x["kcal"]), "p": r1(x["protein"]), "cb": r1(x["carbs"]),
           "f": r1(x["fat"]), "su": r1(x["sugar"]), "na": r0(x["sodium"]), "t": "e", "src": "gyg",
           "sn": "Based on Guzman y Gomez Australia's official figures (Dec 2025); not confirmed for Singapore", "kd": "snack" if snack else "meal"}
    if re.search(r"brekkie", sec, re.I): rec["bf"] = 1
    items.append(rec)
counts["gyg"] = len(gy["items"])

# ---------- Estimates ----------
est = load("estimates.json")
for x in est:
    name = x["name"]
    low = name.lower()
    kind = "drink" if re.search(r"tea|coffee|latte|cappuccino|americano|frappuccino|macchiato|milk", low) else "meal"
    items.append({"i": "est-" + re.sub(r"[^a-z0-9]+", "-", (x["brand"] + " " + name).lower()).strip("-"), "n": name, "b": x["brand"],
                  "c": "Restaurants", "g": x["brand"], "s": x["serving"], "k": r0(x["kcal"]), "p": r1(x.get("protein")),
                  "cb": r1(x.get("carbs")), "f": r1(x.get("fat")), "su": r1(x.get("sugar")), "na": r0(x.get("sodium")),
                  "t": "e", "src": "est", "sn": x.get("note", ""), "kd": kind})
counts["est"] = len(est)

# Exact duplicates (same brand, name and serving) can come from sources listing e.g. dine-in and takeaway
# separately with identical values; keep the first.
seen = set(); unique = []
for it in items:
    key = (it.get("b", ""), it["n"].lower(), it.get("s", ""))
    if key in seen:
        continue
    seen.add(key); unique.append(it)
items[:] = unique

# Drop empty fields to keep the file small.
for it in items:
    for k in [k for k, v in it.items() if v is None or v == "" or v == []]:
        del it[k]

cats = [c for c in ORDER if any(it["c"] == c for it in items)]
out = {
    "info": {"built": datetime.date.today().isoformat(), "hpbAccessed": hpb.get("accessed", ""), "mcdAsOf": mcd.get("asOf", "Dec 2023"),
             "counts": counts, "categories": cats},
    "sources": {
        "hpb": {"label": "HPB SG FoodID", "url": "https://pphtpc.hpb.gov.sg/web/sgfoodid"},
        "mcd": {"label": "McDonald's Singapore", "url": "https://www.mcdonalds.com.sg/nutrition-calculator"},
        "yakun": {"label": "Ya Kun nutrition panel", "url": "https://app.yakun.com/nutritional-information"},
        "kfc": {"label": "KFC Singapore", "url": "https://www.kfc.com.sg/nutritionandallergen"},
        "subway": {"label": "Subway Singapore nutrition guide", "url": "https://subwayisfresh.com.sg/wp-content/uploads/2022/02/Singapore-Nutrition-Information-Webguide-Feb-2022.pdf"},
        "7e": {"label": "7-Eleven Singapore", "url": "https://www.7-eleven.com.sg/products"},
        "liho": {"label": "lihoteasg.org (unofficial)", "url": "https://lihoteasg.org/liho-calories/"},
        "fg": {"label": "Five Guys Singapore", "url": "https://www.fiveguys.sg/nutritional-allergy-information/"},
        "tx": {"label": "Texas Chicken Malaysia figures", "url": "https://malaysia.texaschicken.com/nutritionalinformation.pdf"},
        "gyg": {"label": "Guzman y Gomez Australia figures", "url": "https://www.guzmanygomez.com.au/nutrition/"},
        "est": {"label": "Estimate", "note": "No official data published"},
    },
    "items": items,
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print("wrote", len(items), "foods", counts, "->", os.path.relpath(OUT))
