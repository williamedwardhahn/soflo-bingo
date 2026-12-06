"""Every sighting that can land on a bingo card.

rarity drives base points; `rule` is what the Claude judge checks the photo against.
"""

RARITY_POINTS = {"common": 100, "uncommon": 250, "rare": 500, "legendary": 1000}

ITEMS = [
    # --- wildlife -----------------------------------------------------------
    ("gator", "Alligator", "🐊", "rare", "wildlife", "A live alligator or crocodile, any size, in the wild or a canal."),
    ("baby_gator", "Gator in a Weird Place", "🏊", "legendary", "wildlife", "An alligator somewhere absurd: pool, driveway, golf course green, playground, store."),
    ("iguana", "Iguana", "🦎", "common", "wildlife", "A green iguana (or any large iguana) anywhere."),
    ("frozen_iguana", "Cold-Stunned Iguana", "🧊", "legendary", "wildlife", "An iguana lying stiff / fallen from a tree on a cold day."),
    ("anole", "Anole Push-ups", "🦎", "common", "wildlife", "A small anole lizard, ideally with dewlap out or doing push-ups."),
    ("manatee", "Manatee", "🐄", "rare", "wildlife", "A manatee in the water (snout, back or tail visible is fine)."),
    ("dolphin", "Dolphin", "🐬", "uncommon", "wildlife", "A wild dolphin (fin or body) in the ocean, bay or intracoastal."),
    ("pelican", "Pelican", "🪶", "common", "wildlife", "A brown or white pelican."),
    ("pelican_post", "Pelican on a Post", "🗿", "uncommon", "wildlife", "A pelican perched on a piling, dock post or boat."),
    ("ibis", "White Ibis Gang", "🦢", "common", "wildlife", "One or more white ibises (curved-bill white birds), lawn foraging counts."),
    ("spoonbill", "Roseate Spoonbill", "🦩", "rare", "wildlife", "A pink roseate spoonbill (flamingo-pink bird with a spoon-shaped bill)."),
    ("flamingo", "Real Flamingo", "🦩", "legendary", "wildlife", "A live flamingo (not a lawn ornament)."),
    ("sandhill", "Sandhill Crane", "🦤", "uncommon", "wildlife", "A sandhill crane (tall grey crane, red forehead), bonus if blocking traffic."),
    ("heron", "Great Blue Heron", "🐦", "common", "wildlife", "A great blue heron, egret or other wading bird stalking water."),
    ("osprey", "Osprey / Raptor", "🦅", "uncommon", "wildlife", "An osprey, eagle, hawk or kite, perched, flying or on a nest."),
    ("vulture", "Vulture Committee", "🪦", "common", "wildlife", "One or more vultures, ideally several hanging out together."),
    ("parrot", "Wild Parrots", "🦜", "uncommon", "wildlife", "Feral parrots or parakeets (monk parakeets, conures) in the wild."),
    ("tortoise", "Gopher Tortoise", "🐢", "uncommon", "wildlife", "A gopher tortoise or its burrow with the tortoise visible."),
    ("sea_turtle", "Sea Turtle", "🐢", "rare", "wildlife", "A sea turtle in the water or on the beach (keep your distance!)."),
    ("armadillo", "Armadillo", "🛡️", "uncommon", "wildlife", "A live armadillo."),
    ("raccoon", "Trash Panda", "🦝", "common", "wildlife", "A raccoon, possum or other night bandit."),
    ("snake", "Snake", "🐍", "uncommon", "wildlife", "Any snake (black racer, rat snake, python…). Photo from a safe distance."),
    ("python", "Burmese Python", "🐉", "legendary", "wildlife", "A Burmese python or other giant constrictor in Florida."),
    ("palmetto_bug", "Palmetto Bug", "🪳", "common", "wildlife", "A large cockroach / palmetto bug. Flying ones get respect."),
    ("lovebugs", "Lovebug Swarm", "💕", "common", "wildlife", "Lovebugs (paired flying insects), especially splattered on a car."),
    ("crab", "Land Crab", "🦀", "uncommon", "wildlife", "A land crab, fiddler crab, ghost crab or crab crossing a road."),
    ("jellyfish", "Man o' War", "🎐", "rare", "wildlife", "A Portuguese man o' war or jellyfish washed up on the beach."),
    ("frog", "Cuban Tree Frog", "🐸", "common", "wildlife", "A tree frog stuck to a window, door or wall."),
    ("deer", "Key Deer / Deer", "🦌", "rare", "wildlife", "A Key deer or white-tailed deer in Florida."),
    ("panther", "Florida Panther", "🐆", "legendary", "wildlife", "A Florida panther or bobcat in the wild."),
    ("shark", "Shark Fin", "🦈", "rare", "wildlife", "A shark visible in the water or reeled in by a fisher."),
    ("chickens", "Free-Range Street Chickens", "🐓", "uncommon", "wildlife", "Feral chickens or roosters wandering streets or parking lots."),
    # --- events & people ----------------------------------------------------
    ("golf_cart", "Golf Cart on a Real Road", "🛺", "common", "event", "A golf cart being driven on a public road or parking lot."),
    ("lifted_truck", "Lifted Truck", "🛻", "common", "event", "A dramatically lifted pickup truck, extra points for flags or decals."),
    ("boat_trailer", "Boat Somewhere Weird", "🚤", "uncommon", "event", "A boat on a trailer parked somewhere odd (fast food, driveway on lawn, highway shoulder)."),
    ("sun_shower", "Sun Shower", "🌦️", "uncommon", "event", "Rain falling while the sun is clearly shining."),
    ("lightning", "Lightning Strike", "⚡", "rare", "event", "A visible lightning bolt in a photo."),
    ("flooded_street", "Flooded Street", "🌊", "uncommon", "event", "A street, parking lot or intersection under water."),
    ("waterspout", "Waterspout", "🌪️", "legendary", "event", "A waterspout or funnel cloud over water."),
    ("rocket", "Rocket Launch", "🚀", "rare", "event", "A rocket launch or its trail in the sky."),
    ("sunset", "Epic Sunset", "🌅", "common", "event", "A dramatic Florida sunset or sunrise, sky on fire."),
    ("publix", "Pub Sub Run", "🥪", "common", "event", "A Publix sub, Publix storefront or the Publix bakery case."),
    ("cafecito", "Cafecito Window", "☕", "common", "event", "A Cuban coffee ventanita, colada, cafecito or pastelitos."),
    ("hurricane_prep", "Hurricane Prep", "🌀", "uncommon", "event", "Shutters going up, plywood on windows, sandbags or a picked-clean water aisle."),
    ("snowbird", "Snowbird Plate", "❄️", "common", "event", "An out-of-state license plate (Ontario, Quebec, NY, Michigan…) in Florida."),
    ("flamingo_lawn", "Plastic Flamingo", "🎀", "common", "event", "A plastic lawn flamingo or flamingo decoration."),
    ("santa", "Palm Tree Christmas", "🎄", "uncommon", "event", "Holiday lights on a palm tree, inflatable Santa on a beach or in shorts."),
    ("airboat", "Airboat", "💨", "uncommon", "event", "An airboat in the Everglades or a canal."),
    ("beach_chair", "Beach Tent City", "⛱️", "common", "event", "A crowded beach with umbrellas, tents or a full cabana setup."),
    ("speedo", "Fearless Speedo", "🩲", "rare", "event", "A confident beachgoer in a speedo, from behind or far away (no close-ups of strangers' faces)."),
    ("theme_park", "Theme Park Spires", "🎢", "uncommon", "event", "A roller coaster, castle-like spire or theme park ride."),
    ("neon", "Ocean Drive Neon", "🌴", "uncommon", "event", "Art deco buildings with neon signs, Miami-style."),
    ("parrot_shirt", "Tropical Shirt Energy", "🌺", "common", "event", "Someone in a loud Hawaiian/tropical shirt (shirt is the subject, not a face)."),
    ("fishing_bridge", "Bridge Fishermen", "🎣", "common", "event", "People fishing off a bridge, pier or seawall."),
    ("waffle_house", "Waffle House", "🧇", "common", "event", "A Waffle House sign or restaurant."),
    ("gas_station_gator", "Big Roadside Animal", "🗽", "rare", "event", "A giant roadside statue or sign of an animal (huge gator, giant shrimp, etc.)."),
    ("sinkhole", "Sinkhole", "🕳️", "legendary", "event", "A sinkhole or road collapse (from a safe distance)."),
    ("mango", "Backyard Mangoes", "🥭", "uncommon", "event", "A mango, avocado or coconut tree loaded with fruit."),
    ("cruise", "Cruise Ship", "🛳️", "uncommon", "event", "A cruise ship at port or out at sea."),
    ("pool_float", "Pool Float Escape", "🦄", "rare", "event", "An inflatable pool float somewhere it shouldn't be (blowing down a street, in a canal)."),
]

FREE_ITEM = ("free", "Sunshine State", "☀️", "common", "event", "Free space.")

CATALOG = {i[0]: dict(zip(("id", "name", "emoji", "rarity", "kind", "rule"), i)) for i in ITEMS}
CATALOG["free"] = dict(zip(("id", "name", "emoji", "rarity", "kind", "rule"), FREE_ITEM))

CREWS = {
    "gator": {"name": "Team Gator", "emoji": "🐊", "color": "#3ddc84"},
    "flamingo": {"name": "Team Flamingo", "emoji": "🦩", "color": "#ff4fa3"},
    "iguana": {"name": "Team Iguana", "emoji": "🦎", "color": "#ffb627"},
}

RANKS = [  # (min xp, title)
    (0, "Tourist"),
    (500, "Snowbird"),
    (1500, "Transplant"),
    (3500, "Local"),
    (7000, "Swamp Rat"),
    (12000, "Hurricane Veteran"),
    (20000, "Gator Whisperer"),
    (35000, "Florida Legend"),
]


def rank_for(xp: int) -> dict:
    title, nxt = RANKS[0][1], None
    for i, (need, name) in enumerate(RANKS):
        if xp >= need:
            title = name
            nxt = RANKS[i + 1][0] if i + 1 < len(RANKS) else None
    return {"title": title, "next_at": nxt}
