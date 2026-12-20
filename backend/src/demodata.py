"""Deterministic 400-guest winter-wedding demo dataset.

The same generator powers:
  - the one-click demo seed (POST /api/v1/weddings/{id}/demo-data)
  - the benchmark suite (scripts/benchmark_solver.py)
  - the flagship end-to-end tests (400 guests, wheelchair users, elderly
    comfort zones, the separated uncles, and the late-RSVP Chopras)

Pure stdlib + seeded RNG => byte-identical data everywhere.
"""
from __future__ import annotations

import random

FIRST = ("Aarav Advait Ayaan Dhruv Kabir Reyansh Arjun Aditya Rohan Nikhil "
         "Vihaan Siddharth Ishaan Krish Pranav Varun Karthik Rahul Sameer "
         "Ananya Diya Isha Pooja Priya Meera Kavya Sneha Anika Riya Tara "
         "Nisha Saanvi Aditi Neha Zara Ishita Lakshmi Radhika Simran Tanvi "
         "Ravi Suresh Rajesh Manoj Amit Vikram Deepak Ashok Farhan Imran "
         "Aisha Fatima Zoya Yusuf Kabir Rehana Meera Rohan Dev Kunal Om").split()
SURNAMES = ("Sharma Verma Gupta Malhotra Iyer Nair Reddy Rao Patel Khan "
            "Mehta Joshi Kulkarni Desai Chatterjee Banerjee Mukherjee Singh "
            "Yadav Mishra Tiwari Bose Chopra Kapoor Chopra Rathore Shekhawat "
            "Menon Pillai Bhatt Trivedi Saxena Awasthi Agarwal").split()

TOTAL_CONFIRMED = 400
CANVAS_W, CANVAS_H = 2400, 1600


def build_wedding_data(target: int = 400) -> dict:
    """Returns DB-item-shaped entities for the demo wedding.

    `target` (100–1000) scales the CONFIRMED headcount. The 400-guest
    roster uses the original seed. Above 400, the venue grows a second hall section
    with the same accessible / warm / draught table mix so every size
    stays solvable — used by the UI's large-scale demo buttons (600 / 1000)
    and by scripts/benchmark_solver.py.
    """
    target = max(100, min(1000, int(target)))
    scale = target / 400
    rng = random.Random(20261217)

    # ---------------- venue: 48 tables ---------------------------------
    tables = []
    # 2 VIP head tables (top-centre, warm zone near the stage)
    for i in range(2):
        tables.append({
            "tableId": f"tbl_head_{i+1}", "name": f"Head Table {i+1}",
            "shape": "rect", "capacity": 16, "x": 900 + i * 740, "y": 460,
            "zone": "warm", "wheelchairAccessible": True, "vipEligible": True,
            "locked": False,
        })
    # A dedicated row with wider aisles in front of the regular tables.
    for i in range(4):
        x = [640, 1080, 1560, 2140][i]
        y = 740
        tables.append({
            "tableId": f"tbl_acc_{i+1}", "name": f"Table A{i+1} (Accessible)",
            "shape": "round", "capacity": 10, "x": x, "y": y,
            "zone": "warm" if x > 1850 else "neutral",
            "wheelchairAccessible": True, "vipEligible": False, "locked": False,
        })
    # 34 standard rounds — right third is the warm zone (heaters along wall)
    warm_rounds, neutral_rounds = 0, 0
    for i in range(34):
        col = i % 6
        row = i // 6
        x = [600, 920, 1240, 1640, 2010, 2330][col]
        y = 1060 + row * 310
        zone = "neutral"
        if x > 1850:
            zone = "warm"
            warm_rounds += 1
        else:
            neutral_rounds += 1
        tables.append({
            "tableId": f"tbl_r{i+1:02d}", "name": f"Table {i+1}",
            "shape": "round", "capacity": 10, "x": x, "y": y, "zone": zone,
            "wheelchairAccessible": False, "vipEligible": False, "locked": False,
        })
    # 8 draughty rect tables near the entrance corridor (left edge)
    for i in range(8):
        tables.append({
            "tableId": f"tbl_d{i+1:02d}", "name": f"Table D{i+1}",
            "shape": "rect", "capacity": 8, "x": 260, "y": 430 + i * 290,
            "zone": "draught", "wheelchairAccessible": False,
            "vipEligible": False, "locked": False,
        })

    # ---------------- guests --------------------------------------------
    guests, households, constraints = [], [], []
    used_names = set()
    hid = 0

    def unique_name(surname):
        """Unique guest name; falls back to a numbered cousin branch when
        a surname's first-name space is exhausted (large weddings)."""
        for _ in range(120):
            name = f"{rng.choice(FIRST)} {surname}"
            if name not in used_names:
                used_names.add(name)
                return name
        n = 2
        while True:
            name = f"{rng.choice(FIRST)} {surname} ({n})"
            if name not in used_names:
                used_names.add(name)
                return name
            n += 1

    def add_household(surname, size, *, status="confirmed", elderly=0,
                      wheelchair=0, children=0, vip=0, hh_id=None):
        nonlocal hid
        hid += 1
        h = {
            "householdId": hh_id or f"hh_{hid:03d}",
            "name": f"The {surname} Family",
            "inviteCode": "",  # assigned by the handler
        }
        households.append(h)
        members = []
        for k in range(size):
            if k < elderly:
                age = "elderly"
            elif k >= size - children:
                age = "child"
            else:
                age = "adult"
            members.append({
                "guestId": f"g_{hid:03d}_{k}",
                "name": unique_name(surname),
                "householdId": h["householdId"],
                "householdName": h["name"],
                "rsvpStatus": status,
                "ageGroup": age,
                "wheelchair": k < wheelchair,
                "vip": k < vip,
                "dietary": rng.choice(["", "", "vegetarian", "vegan", "jain",
                                       "no-spice"]) if k == 0 else "",
                "language": "hindi" if rng.random() < 0.3 else "english",
                "notes": "", "plusOneOf": "",
            })
        return members

    # --- the wedding party: 12 VIPs (couple's families, head tables)
    vip_members = []
    for surname in ("Shekhawat", "Rathore"):
        members = add_household(surname, 6, elderly=2, wheelchair=1, vip=6)
        vip_members += members
        guests += members
    for m in vip_members:
        m["vip"] = True
    for surname in ("Rathore", "Shekhawat"):
        ids = [m["guestId"] for m in vip_members
               if surname in m["name"]][:6]
        constraints.append({
            "type": "vip_table", "priority": "high", "guests": ids,
            "params": {},
        })

    # --- the Rathore core: 8-person must-sit-together extended family
    rathore_core = add_household("Rathore", 8)  # separate household entity
    # (note: distinct from the VIP Rathores above — cousins branch)
    guests += rathore_core
    constraints.append({
        "type": "together", "priority": "mandatory",
        "guests": [m["guestId"] for m in rathore_core], "params": {},
    })

    # --- the famous separated uncles
    unc = add_household("Malhotra", 4, elderly=1)
    guests += unc
    uncle_a = next(m for m in unc if m["ageGroup"] == "adult")
    uncle_b = unc[-1] if unc[-1]["ageGroup"] == "adult" else unc[1]
    uncle_a["name"] = "Rajesh Malhotra"
    uncle_b["name"] = "Suresh Malhotra"
    used_names.update({uncle_a["name"], uncle_b["name"]})
    constraints.append({
        "type": "separate", "priority": "mandatory",
        "guests": [uncle_a["guestId"], uncle_b["guestId"]], "params": {},
    })
    # ... and a second feud: business partners
    p1 = add_household("Mehta", 3)
    p2 = add_household("Shah", 3)
    guests += p1 + p2
    constraints.append({
        "type": "separate", "priority": "mandatory",
        "guests": [p1[0]["guestId"], p2[0]["guestId"]], "params": {},
    })

    # --- the late-RSVP family: 1 confirmed + 3 pending (the Chopras)
    chopra = add_household("Chopra", 4, hh_id="hh_chopra")
    chopra[0]["rsvpStatus"] = "confirmed"
    for member in chopra[1:]:
        member["rsvpStatus"] = "pending"
    guests += chopra

    # --- RSVP churn for realistic dashboard stats
    for surname in ("Bose", "Nair", "Trivedi"):
        guests += add_household(surname, 4, status="pending")
    guests += add_household("Saxena", 2, status="declined")

    # --- fill up to the target confirmed count (~30% bring a child) -----
    made = len([g for g in guests if g["rsvpStatus"] == "confirmed"])
    while made < target - 10:
        surname = rng.choice(SURNAMES)
        size = rng.choice([2, 3, 3, 4, 4, 5, 6])
        children = 1 if (size >= 3 and rng.random() < 0.32) else 0
        guests += add_household(surname, size, children=children)
        made += size

    # --- cohorts scale with the wedding size (identical at 400) ---------
    n_wheelchair = max(8, int(round(8 * scale)))
    n_elderly = max(40, int(round(40 * scale)))
    n_guardians = max(28, int(round(28 * scale)))

    # --- accessibility cohort ---------------------------------------------
    wheelchair_added = sum(1 for g in guests if g["wheelchair"])
    while wheelchair_added < n_wheelchair:
        cand = rng.choice([g for g in guests if g["rsvpStatus"] == "confirmed"
                           and not g["wheelchair"]
                           and g["ageGroup"] == "adult"])
        cand["wheelchair"] = True
        wheelchair_added += 1

    # --- elderly cohort and children with guardians -----------------------
    elderly = [g for g in guests if g["ageGroup"] == "elderly"]
    while len(elderly) < n_elderly:
        cand = rng.choice([g for g in guests
                           if g["rsvpStatus"] == "confirmed"
                           and g["ageGroup"] == "adult"])
        cand["ageGroup"] = "elderly"
        elderly.append(cand)
    kids = [g for g in guests if g["ageGroup"] == "child"]
    for kid in kids[:n_guardians]:
        adult = next((g for g in guests if g["rsvpStatus"] == "confirmed"
                      and g["ageGroup"] == "adult"
                      and g["householdId"] == kid["householdId"]), None)
        if adult:
            constraints.append({
                "type": "guardian", "priority": "high",
                "guests": [adult["guestId"], kid["guestId"]], "params": {},
            })

    # --- soft preferences: friends who want to be near each other ---------
    n_nearby = max(8, int(round(8 * scale)))
    n_soft = max(6, int(round(6 * scale)))
    pool = [g for g in guests if g["rsvpStatus"] == "confirmed"]
    for _ in range(n_nearby):
        a, b = rng.sample(pool, 2)
        constraints.append({
            "type": "nearby", "priority": "medium",
            "guests": [a["guestId"], b["guestId"]], "params": {},
        })
    for _ in range(n_soft):
        a, b = rng.sample(pool, 2)
        constraints.append({
            "type": "together", "priority": "low",
            "guests": [a["guestId"], b["guestId"]], "params": {},
        })

    # --- mandatory family cores (~24 households get a must-together) ------
    n_cores = max(24, int(round(24 * scale)))
    by_hh = {}
    for g in guests:
        if g["rsvpStatus"] == "confirmed":
            by_hh.setdefault(g["householdId"], []).append(g)
    big_hhs = [h for h, m in by_hh.items() if len(m) >= 4]
    rng.shuffle(big_hhs)
    # The uncles share a household but must never form a mandatory unit.
    big_hhs.remove(uncle_a["householdId"])
    for h in big_hhs[:n_cores]:
        members = by_hh[h][:5]
        constraints.append({
            "type": "together", "priority": "mandatory",
            "guests": [m["guestId"] for m in members], "params": {},
        })

    confirmed = [g for g in guests if g["rsvpStatus"] == "confirmed"]
    while len(confirmed) > target:
        g = confirmed.pop()
        g["rsvpStatus"] = "pending"
    while len(confirmed) < target:
        surname = rng.choice(SURNAMES)
        made_list = add_household(surname, 1)
        for g in made_list:
            guests.append(g)
            confirmed.append(g)

    # --- venue scaling: above 400, add a second hall section ---------------
    # clones cycle the existing (non-head) tables so the accessible /
    # warm / draught mix stays proportional; ~19% seat headroom is kept.
    seats = sum(t["capacity"] for t in tables)
    needed = int(target * 1.19)
    if needed > seats:
        src = [t for t in tables if not t["vipEligible"]]
        n_new = (needed - seats + 9) // 10
        for i in range(n_new):
            base = src[i % len(src)]
            col, row = i % 6, i // 6
            nt = dict(base)
            nt["tableId"] = f"tbl_x{i:03d}"
            nt["name"] = f"Table X{i}"
            nt["x"] = 2710 + col * 370
            nt["y"] = 460 + row * 310
            nt["vipEligible"] = False
            tables.append(nt)

    return {
        "wedding": {
            "name": "Aditi & Arjun — Winter Shaadi",
            "eventDate": "2026-12-28",
            "venueName": "Rosewood Lawns, New Delhi",
            "status": "planning",
            "guestCapacity": max(460, needed),
            "venue": {
                "entrance": {"x": 100, "y": 800},
                "stage": {"x": 1200, "y": 60},
                "dimensions": {
                    "w": max(CANVAS_W, max(t["x"] for t in tables) + 260),
                    "h": max(CANVAS_H, max(t["y"] for t in tables) + 260),
                },
            },
            "solverWeights": {},
        },
        "guests": guests,
        "households": households,
        "tables": tables,
        "constraints": constraints,
    }
