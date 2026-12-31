#!/usr/bin/env python3
"""Dish -> estimated nutrition. Every number here is an ESTIMATE; Stanford publishes none.

A rule gives one serving of a dish as grams of USDA foods (cooked weights, cooking oil included).
Nutrients are then summed from USDA SR Legacy. Dishes that match no rule get no numbers.

    python3 nutrition.py /path/to/FoodData_Central_sr_legacy_food_csv_2018-04   # rebuild data/usda.json
"""
import csv, json, pathlib, re, sys

DATA = pathlib.Path(__file__).parent / "data" / "usda.json"
NUT = {"1008": "kcal", "1003": "protein", "1005": "carbs", "1004": "fat", "1079": "fiber", "1258": "satfat",
       "1093": "sodium", "1087": "calcium", "1089": "iron", "1092": "potassium", "1090": "magnesium",
       "1095": "zinc", "1162": "vit_c", "1106": "vit_a", "1114": "vit_d", "1178": "b12", "1190": "folate",
       "1278": "epa", "1272": "dha"}
FOODS = {  # short name -> USDA fdc_id, or exact description
 "oats": 173905, "egg": 172187, "egg_boiled": 173424, "chicken": 171477, "thigh": 172388, "salmon": 175168,
 "cod": 171956, "black_cod": "Fish, sablefish, cooked, dry heat", "tritip": 168735, "beef": 171799, "patty": 171797, "turkey": 171506, "tofu": 174290,
 "rice": 168878, "brown_rice": 169704, "wild_rice": 168897, "potato": 170093, "mash": 168555, "fries": 170698,
 "asparagus": 168390, "broccoli": 169967, "pasta": 169737, "lentils": 172421, "chickpeas": 173757,
 "black_beans": 173735, "white_beans": 175203, "quinoa": 168917, "spinach": 168462, "romaine": 169247,
 "tomato": 170457, "mozzarella": 170847, "parmesan": 170848, "cheddar": 173414, "oil": 172336, "butter": 173410,
 "cream": 170859, "banana": 173944, "apple": 171688, "orange": 169918, "strawberry": 167762, "melon": 169092,
 "yogurt": 170903, "bread": 172688, "naan": 171845, "bun": 172796, "marinara": 171192, "hummus": 174289,
 "pancake": 175009, "waffle": 167516, "chips": 167558, "tortilla": 175037, "corn_tortilla": 175036,
 "edamame": 168411, "mushroom": 169252, "pepper": 170108, "zucchini": 169292, "carrot": 170394, "cabbage": 169976,
 "onion": 170001, "sour_cream": 171257, "pizza": 173293, "milk": 171267, "bacon": 167914, "pork": 167844, "ham": 168296, "pork_sausage": 174578, "shrimp": 175180, "gf_waffle": 174105,
 "rice_noodles": 168914, "corn": "Corn, sweet, yellow, cooked, boiled, drained, without salt",
 "collards": "Collards, cooked, boiled, drained, without salt", "coconut_milk": "Nuts, coconut milk, canned (liquid expressed from grated meat and water)",
 "green_beans": "Beans, snap, green, cooked, boiled, drained, without salt",
 "spinach_cooked": "Spinach, cooked, boiled, drained, without salt",
 "egg_noodles": 169732 , 
 "soy_sauce": "Soy sauce made from soy and wheat (shoyu)", "salt": "Salt, table", "sugar": "Sugars, granulated",
 "flour": "Wheat flour, white, all-purpose, enriched, bleached", "pineapple": "Pineapple, raw, all varieties",
}

# pattern | role | what one serving looks like | grams per serving | confidence
# salt is added explicitly because cooked USDA entries are unsalted. Specific patterns come first.
RULES = """
steel cut oatmeal|starch|1 cup cooked (one full ladle)|oats 234 salt 0.5|high
overnight oats|starch|3/4 cup|oats 120 yogurt 60 banana 30 sugar 6|low
hard boiled egg|main|2 eggs|egg_boiled 100|high
scrambled eggs|main|3/4 cup (about 3 eggs)|egg 150 oil 3|high
chicken.*scramble|main|1 cup|egg 120 chicken 45 cheddar 14 oil 4|medium
tofu scramble|main|1 cup|tofu 150 pepper 30 spinach 20 oil 7 salt 0.8|medium
chilaquiles|main|1 cup|tortilla 50 egg 75 tomato 50 cheddar 14 sour_cream 15 oil 8 salt 0.8|medium
open faced breakfast sandwich|main|1 open sandwich|bread 40 egg 60 cheddar 14 spinach 15 oil 3|low
breakfast burrito|main|1 burrito|tortilla 70 egg 100 black_beans 40 cheddar 20 potato 40 oil 5 salt 0.8|low
frittata|main|1 slice (palm-sized)|egg 130 mozzarella 20 spinach 30 tomato 30 oil 4 salt 0.6|medium
smoked bacon|main|3 strips|bacon 26|medium
pork sausage power scramble|main|1 cup|egg 115 pork_sausage 40 pepper 25 oil 3|medium
bacon scramble|main|1 cup|egg 125 bacon 14 cheddar 12 oil 3|medium
hash brown|starch|1 patty|fries 60|medium
sweet potato hash|starch|3/4 cup|potato 110 pepper 30 onion 20 oil 8 salt 0.6|medium
pancakes|starch|2 pancakes, no syrup|pancake 76|medium
gluten-free waffles|starch|1 waffle|gf_waffle 45|medium
waffles|starch|1 round waffle, no syrup|waffle 75|medium
french toast|starch|3 sticks or 1 slice|bread 45 egg 20 milk 15 sugar 6 oil 5|low
seasonal fruit|fruit|1 cup|melon 60 orange 45 strawberry 30 apple 30|medium
grilled pineapple|fruit|2 rings|pineapple 110 sugar 5 oil 2|medium
breakfast potatoes|starch|3/4 cup|potato 130 oil 7 salt 0.7|medium
tater tots|starch|1 cup|fries 95|medium
chicken apple sausage|main|2 links|thigh 85 apple 12 oil 5 salt 1.4|medium
(rotisserie chicken|roasted? chicken)|main|1 leg-and-thigh or breast, about 4 oz without bone|thigh 115 oil 3 salt 0.9|medium
fried chicken|main|1 large piece, about 4 oz without bone|thigh 115 flour 20 oil 12 salt 1.2|medium
chicken tinga tostada|main|2 tostadas|corn_tortilla 50 thigh 100 tomato 40 onion 20 sour_cream 10 oil 9 salt 1|medium
thai red curry beef|main|1 cup (2 ladles)|tritip 90 coconut_milk 70 pepper 30 green_beans 25 oil 3 salt 1|low
goan beef vindaloo|main|1 cup (2 ladles)|tritip 95 tomato 50 onion 25 potato 30 oil 8 salt 1|low
thai tamarind tofu|main|1 cup|tofu 130 pepper 30 oil 9 sugar 8 soy_sauce 8|medium
barbacoa tofu|main|1 cup|tofu 130 tomato 30 onion 20 oil 8 salt 0.9|medium
refried beans|side|1/2 cup|black_beans 115 oil 5 salt 0.6|medium
^black beans$|side|1/2 cup|black_beans 90 oil 2 salt 0.5|high
aloo gobi|veg|3/4 cup|potato 60 broccoli 60 oil 7 salt 0.6|low
collard greens|veg|3/4 cup|collards 125 oil 5 salt 0.8|medium
(charred corn|elote|esquites|corn on the cob)|starch|1/2 cup or 1 short cob|corn 85 oil 3 salt 0.3|medium
tortellini|starch|1 cup|pasta 115 mozzarella 22 egg 8 oil 5 salt 0.8|low
creamy pesto|starch|1 cup|pasta 130 oil 10 cream 20 parmesan 7 salt 0.6|low
egg noodles|starch|1 cup|egg_noodles 140 butter 8 salt 0.5|medium
^brown rice$|starch|3/4 cup (one scoop)|brown_rice 125 salt 0.4|high
^(steamed )?(jasmine|basmati) rice$|starch|3/4 cup (one scoop)|rice 120 salt 0.4|high
(mexican|spanish) rice|starch|3/4 cup|rice 112 tomato 15 oil 5 salt 0.8|medium
hot honey bbq chicken|main|1 palm-sized portion|thigh 115 sugar 14 oil 6 salt 1|low
teriyaki chicken|main|1 palm-sized portion|thigh 115 soy_sauce 12 sugar 9 oil 5|medium
(furikake-crusted|grilled) tofu|main|1 slab, size of your palm|tofu 140 oil 7 salt 0.8|medium
lentil soup|side|1 cup|lentils 110 tomato 40 carrot 25 onion 20 oil 4 salt 1.4|medium
scalloped potatoes|starch|3/4 cup|potato 120 cream 25 cheddar 12 butter 4 salt 0.7|medium
roti|starch|1/2 piece|naan 45|medium
vietnamese grilled pork|main|1 palm-sized portion|pork 105 oil 4 sugar 5 salt 0.9|medium
pulled pork|main|3/4 cup|pork 110 sugar 12 marinara 20 salt 0.9|medium
al pastor$|main|2 tacos|corn_tortilla 50 pork 90 pineapple 25 onion 15 oil 5 salt 0.9|low
(pepperoni|meat).*pizza|main|2 slices|pizza 214 pork_sausage 16|medium
shrimp tostadas|main|2 tostadas|corn_tortilla 50 shrimp 90 cabbage 30 sour_cream 10 oil 8 salt 0.8|low
^grilled chicken$|main|1 piece, size of your palm (4 oz)|chicken 115 oil 3 salt 0.8|high
greek lemon chicken|main|1 cup (5-6 chunks plus potato)|thigh 110 potato 90 oil 9 salt 1|medium
butter chicken|main|1 cup (2 ladles)|thigh 115 cream 25 butter 10 marinara 80 onion 20 salt 0.8|medium
tikka masala|main|1 cup (2 ladles)|chicken 115 cream 22 oil 7 marinara 90 onion 20 salt 0.8|medium
teriyaki glazed chicken$|main|1 palm-sized portion|thigh 115 soy_sauce 12 sugar 9 oil 5|medium
smothered chicken|main|1 piece with gravy|thigh 120 flour 10 cream 15 oil 8 onion 25 salt 1.2|medium
philly sandwich|main|1 sandwich|bun 55 chicken 90 mozzarella 28 pepper 25 onion 25 oil 7 salt 1|low
lemongrass chicken banh mi|main|1 sandwich|bun 65 chicken 85 carrot 25 oil 7 soy_sauce 6|low
pollo|main|1 palm-sized portion with sauce|thigh 120 tomato 40 oil 6 salt 1|medium
chicken noodle soup|side|1 cup|egg_noodles 40 chicken 25 carrot 20 salt 1.8|medium
(baked|seared|roasted) salmon|main|1 fillet, size of your palm (4 oz)|salmon 115 salt 0.7|high
seared cod|main|1 fillet, size of your palm (4 oz)|cod 120 oil 6 salt 0.7|high
black cod|main|1 fillet (4 oz)|black_cod 115 sugar 6 soy_sauce 8|low
grilled tri tip|main|3-4 slices (4 oz)|tritip 115 oil 4 salt 0.8|high
beef stew|main|1 1/4 cups|tritip 95 potato 60 carrot 40 onion 30 oil 6 salt 1.3|medium
meatloaf|main|1 slice (deck of cards and a half)|beef 110 bread 15 egg 10 onion 20 marinara 25 sugar 5 salt 1|medium
beef.*broccoli bowl|main|1 1/2 cups including rice|tritip 90 broccoli 60 brown_rice 120 edamame 20 soy_sauce 15 sugar 10 oil 8|medium
beef taco station|main|2 tacos, beans, light crema|corn_tortilla 50 beef 85 cheddar 15 black_beans 40 romaine 15 tomato 25 sour_cream 10 oil 5 salt 1|medium
turkey burger with bun|main|1 burger|bun 55 turkey 100 tomato 20 romaine 10 oil 3 salt 1|medium
^turkey burger|main|1 patty|turkey 100 oil 3 salt 1|medium
^burger bar|main|1 burger with cheese|bun 55 patty 95 cheddar 21 tomato 20 romaine 10 onion 10 salt 1|medium
black bean (burger|patty)|main|1 patty|black_beans 60 brown_rice 25 egg 10 flour 6 oil 6 salt 0.8|low
lemon tofu|main|1 cup (6-7 cubes)|tofu 140 zucchini 40 oil 8 salt 0.8|medium
blackened tofu|main|1 slab, size of your palm|tofu 140 flour 10 oil 8 salt 1|medium
tofu stir fry|main|1 cup|tofu 120 green_beans 60 oil 8 soy_sauce 10|medium
mapo tofu|main|1 cup|tofu 130 zucchini 40 mushroom 20 oil 9 soy_sauce 12 sugar 4|medium
mongolian tofu|main|1 cup|tofu 130 onion 30 oil 8 soy_sauce 14 sugar 8|medium
lemongrass tofu$|main|1 slab, size of your palm|tofu 140 oil 8 soy_sauce 8 sugar 4|medium
chana masala|side|3/4 cup|chickpeas 125 marinara 50 onion 20 oil 6 salt 0.7|medium
white bean stew|side|1 cup|white_beans 130 tomato 60 carrot 25 onion 20 oil 5 salt 1|medium
black bean chili|side|1 cup|black_beans 130 tomato 70 onion 20 pepper 20 oil 5 salt 1.2|medium
seasoned black beans|side|1/2 cup|black_beans 90 oil 2 salt 0.5|high
bbq baked beans|side|1/2 cup|white_beans 90 sugar 12 marinara 20 salt 0.6|medium
flavor forward legumes|side|1/2 cup|lentils 50 chickpeas 45 oil 5 salt 0.5|medium
performance bar|side|1 bowl: 1 cup spinach, 1/2 cup vegetables, 1/4 cup beans, 1 egg, 2 tbsp hummus|spinach 30 tomato 40 carrot 40 chickpeas 40 egg_boiled 50 hummus 30|medium
craveable grains|starch|3/4 cup|quinoa 70 brown_rice 60 oil 5 salt 0.5|medium
citrus quinoa|starch|3/4 cup|quinoa 90 chickpeas 40 oil 6 salt 0.5|medium
wild rice pilaf|starch|3/4 cup|brown_rice 75 wild_rice 40 carrot 10 sugar 5 oil 2 salt 0.6|medium
steamed rice|starch|3/4 cup (one scoop)|rice 120 salt 0.4|high
fried rice|starch|3/4 cup|rice 115 carrot 15 oil 8 soy_sauce 8|medium
dirty rice|starch|3/4 cup|rice 105 beef 20 pepper 10 butter 5 oil 3 salt 0.8|medium
rice pilaf|starch|3/4 cup|rice 115 onion 10 oil 4 butter 3 salt 0.7|medium
(lemon|jeera|butter|cilantro.*) rice|starch|3/4 cup (one scoop)|rice 118 oil 3 salt 0.6|medium
aglio e olio|starch|1 cup|pasta 140 oil 11 salt 0.8|medium
garlic & lemon|starch|1 cup|pasta 140 oil 10 salt 0.8|medium
penne pasta \\(gluten-free|starch|1 cup plain|rice_noodles 130|low
pasta marinara|starch|1 cup|pasta 120 marinara 100 oil 4|medium
pasta alfredo|starch|1 cup|pasta 130 cream 35 butter 7 parmesan 10 mozzarella 8 salt 0.6|medium
pasta pesto|starch|1 cup|pasta 135 oil 14 parmesan 7 salt 0.6|medium
mac & cheese|starch|3/4 cup|pasta 100 cheddar 28 milk 40 butter 8 salt 0.6|medium
yakisoba|starch|1 cup|egg_noodles 120 cabbage 30 carrot 15 oil 8 soy_sauce 12 sugar 3|medium
(hong kong noodles|chow mein)|starch|1 cup|egg_noodles 130 cabbage 25 oil 8 soy_sauce 10|medium
roasted.*potatoes|starch|3/4 cup (6-7 chunks)|potato 130 oil 7 salt 0.7|high
mashed potatoes|starch|1/2 cup (one scoop)|mash 115 cream 5|high
(french fries|onion rings)|starch|1 cup|fries 95|medium
tortilla chips|starch|12 chips|chips 28|high
naan|starch|1/2 piece|naan 45|high
(assorted bread|dinner rolls|cornbread|hawaiian roll)|starch|1 slice|bread 38|medium
(cheese|handmade|hawaiian).*pizza|main|2 slices|pizza 214|medium
cheese quesadilla|main|2 wedges|tortilla 60 mozzarella 50 oil 5|medium
seasonal vegetable board|veg|1 cup roasted|zucchini 50 pepper 45 broccoli 45 carrot 25 oil 6 salt 0.5|medium
seasonal steamed vegetables|veg|1 cup|broccoli 60 carrot 50 zucchini 50 salt 0.4|high
seasonal roasted vegetables|veg|1 cup|zucchini 50 pepper 45 broccoli 45 carrot 25 oil 7 salt 0.5|medium
butter vegetables|veg|3/4 cup|broccoli 45 carrot 40 green_beans 40 sour_cream 15 oil 4 salt 0.6|medium
asparagus|veg|6-7 spears|asparagus 110 oil 4 sugar 3 salt 0.5|high
broccolini|veg|1 cup|broccoli 130 oil 5 salt 0.5|high
broccoli$|veg|1 cup|broccoli 140 oil 6 salt 0.5|high
cabbage stir fry|veg|1 cup|cabbage 140 oil 5 salt 0.7|high
creamed spinach|veg|1/2 cup|spinach_cooked 100 sour_cream 20 butter 7 flour 4 salt 0.5|medium
fajitas? vegetables|veg|3/4 cup|pepper 60 onion 40 mushroom 20 oil 5 salt 0.5|high
(caramelized|onions & peppers).*|veg|1/4 cup|onion 60 oil 3 sugar 3|medium
green beans|veg|1 cup|green_beans 125 oil 5 salt 0.6|high
brussels sprouts|veg|1 cup|cabbage 60 broccoli 70 oil 7 salt 0.6|low
(roasted mushrooms|hongos)|veg|3/4 cup|mushroom 115 oil 7 salt 0.6|medium
zucchini & corn|veg|3/4 cup|zucchini 100 onion 15 oil 5 salt 0.5|low
"""
ERROR = {"high": .15, "medium": .25, "low": .40}   # assumed +/- range on calories if you hit the portion
_rules = []
for _line in RULES.strip().splitlines():
    _p, _role, _unit, _g, _conf = (_line.replace("\\|", "\0")).rsplit("|", 4)
    _t = _g.split()
    _rules.append((re.compile(_p, re.I), _role, _unit, {_t[i]: float(_t[i + 1]) for i in range(0, len(_t), 2)}, _conf))

MEATLESS = re.compile(r"plant|vegan|veggie|meatless|chick'n|beyond|impossible|soy ?chorizo|\"egg\"", re.I)
PORK = re.compile(r"\b(pork|bacon|ham|prosciutto|pancetta|salami|pepperoni|chorizo|bratwurst|lard|carnitas|"
                  r"sausages?|hot dogs?|andouille|deli meats?|char siu)\b", re.I)
OK_SAUSAGE = re.compile(r"(chicken|turkey|beef|vegan|veggie|plant[- ]\w+)[\w\s-]{0,20}(sausages?|hot dogs?|bacon|chorizo)", re.I)


UNKNOWN = re.compile(r"refer to|chef's choice|of the day|assort|station|\bbar\b", re.I)
MEAT = {
 "pork": PORK,
 "beef": re.compile(r"\b(beef|steak|tri tip|meatloaf|oxtail|brisket|veal|bulgogi|kalbi|birria|burger bar|philly|bolognese)\b", re.I),
 "chicken": re.compile(r"\b(chicken|turkey|poultry|duck)\b", re.I),
 "fish": re.compile(r"\b(fish|salmon|cod|tuna|tilapia|shrimp|crab|prawns?|clams?|seafood|anchov\w+|poke)\b", re.I)}
ALLERGENS = ("COCONUT", "EGG", "FISH", "MILK", "PEANUTS", "SESAME", "SHELLFISH", "SOY", "TREENUTS", "WHEAT")
PLANT_NAME = re.compile(r"(plant|meatless|vegan|veggie|vegetarian|beyond|impossible|chick'n|oyster mushroom|chicken flavor|vegetarian oyster)[^,;(]*", re.I)


def flags(dish):
    """What a dish contains or MIGHT contain. When Stanford doesn't say, assume it might."""
    tags, name, ing = set(dish["tags"]), dish["name"], dish["ingredients"]
    if name == "Performance Bar":       # serve-yourself salad; our plate is only the spinach, vegetables, beans, egg and hummus
        return {"meat": [], "veg": 1, "halal": True, "allergens": ["EGG", "SESAME", "SOY"], "allergensKnown": True}
    veg = bool({"vegan", "vegetarian"} & tags); text = f"{name} ; {ing}"; out = set()
    vague = not veg and (not ing or bool(UNKNOWN.search(text)))
    if not veg:
        clean = PLANT_NAME.sub(" ", text)
        out |= {k for k, rx in MEAT.items() if k != "pork" and rx.search(clean)}
        if PORK.search(OK_SAUSAGE.sub("", clean)) or (vague and not re.search(r"burger bar|chicken|turkey|beef|tri tip|tofu", name, re.I)): out.add("pork")
        if vague: out.add("vague")
    halal = "halal" in tags or bool(re.search(r"(?<!NON-)(?<!NON )\[ ?HALAL ?\]", ing)) or veg
    if re.search(r"non-halal|\bwine\b(?! vinegar)|alcohol", ing, re.I) or "pork" in out: halal = False
    said = dish["allergens"].upper().replace("TREE NUTS", "TREENUTS")
    a = [x for x in ALLERGENS if re.search(rf"\b{x}\b", said)]
    return {"meat": sorted(out - {"vague"}), "veg": 2 if "vegan" in tags else 1 if veg else 0, "halal": halal,
            "allergens": a, "allergensKnown": bool(ing or a) and not vague}


def estimate(dish, db):
    """Nutrition for one serving, or None when no rule fits."""
    for pat, role, unit, grams, conf in _rules:
        if pat.search(dish["name"]) and not (role == "main" and MEATLESS.search(dish["name"])):
            n = {k: sum(g / 100 * db[f].get(k, 0) for f, g in grams.items()) for k in set(NUT.values())}
            n["omega3"] = n.pop("epa") + n.pop("dha")
            return {"name": dish["name"], "grams": sum(grams.values()), "role": role, "unit": unit, "n": n, "conf": conf, "err": ERROR[conf],
                    "tags": dish["tags"], "chicken": bool({"chicken", "thigh"} & set(grams)),
                    "bone": bool(re.search(r"without bone", unit)), "standing": False}
    return None


def load():
    return json.loads(DATA.read_text())["foods"]


def build(src):
    src = pathlib.Path(src)
    rows = {r["fdc_id"]: r["description"] for r in csv.DictReader(open(src / "food.csv"))}
    by_desc = {v: k for k, v in rows.items()}
    ids = {}
    for name, ref in FOODS.items():
        fid = str(ref) if isinstance(ref, int) else by_desc.get(ref)
        if fid not in rows:
            raise SystemExit(f"USDA food not found: {name} = {ref!r}")
        ids[fid] = name
    out = {n: {"usda": rows[i], "fdc_id": int(i)} for i, n in ids.items()}
    for r in csv.DictReader(open(src / "food_nutrient.csv")):
        if r["fdc_id"] in ids and r["nutrient_id"] in NUT:
            out[ids[r["fdc_id"]]][NUT[r["nutrient_id"]]] = float(r["amount"])
    DATA.write_text(json.dumps({"source": "USDA FoodData Central, SR Legacy (April 2018), per 100 g", "foods": out}, indent=1))
    for k in sorted(set(NUT.values())):
        miss = [n for n, v in out.items() if k not in v]
        if miss: print("USDA has no value for", k, "->", ", ".join(miss))


if __name__ == "__main__":
    build(sys.argv[1])
