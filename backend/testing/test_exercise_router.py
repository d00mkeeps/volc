import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

# Ensure backend/ is importable when running pytest from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.llm.exercise_router import ExerciseRouterService


@pytest.fixture(scope="module")
def catalog():
    dump_path = REPO_DIR / "testing" / "exercises_dump.json"
    with open(dump_path, "r") as f:
        return json.load(f)


@pytest.mark.asyncio
async def test_routes_strength_shorthand_and_slang(catalog):
    router = ExerciseRouterService()
    exercises = [
        {"name": "Bench Press"},
        {"name": "OHP"},
        {"name": "RDL"},
        {"name": "Pullups"},
        {"name": "DB Curl"},
    ]
    resolved = await router.resolve_exercises(exercises, catalog=catalog, allow_llm=False)

    by_name = {ex["name"]: ex for ex in resolved}
    assert by_name["Bench Press"]["definition_id"] is not None
    assert "Bench Press" in by_name["Bench Press"]["canonical_name"]

    assert by_name["OHP"]["definition_id"] is not None
    assert by_name["OHP"]["canonical_name"] == "Barbell Standing Shoulder Press"

    assert by_name["RDL"]["definition_id"] is not None
    assert "Romanian Deadlift" in by_name["RDL"]["canonical_name"]

    assert by_name["Pullups"]["definition_id"] is not None
    assert "Pull" in by_name["Pullups"]["canonical_name"]

    assert by_name["DB Curl"]["definition_id"] is not None
    assert "Curl" in by_name["DB Curl"]["canonical_name"]


@pytest.mark.asyncio
async def test_routes_cardio_variants_to_canonical_cardio_ids(catalog):
    router = ExerciseRouterService()
    exercises = [
        {"name": "9k run"},
        {"name": "treadmill"},
        {"name": "spin bike"},
        {"name": "erg"},
        {"name": "swim"},
        {"name": "outdoor walk"},
    ]
    resolved = await router.resolve_exercises(exercises, catalog=catalog, allow_llm=False)

    expected = {
        "9k run": "Running (Outdoor)",
        "treadmill": "Running (Treadmill)",
        "spin bike": "Cycling (Stationary Bike)",
        "erg": "Rowing (Machine)",
        "swim": "Swimming",
        "outdoor walk": "Walking (Outdoor)",
    }
    by_name = {ex["name"]: ex for ex in resolved}
    for raw, canonical in expected.items():
        assert by_name[raw].get("definition_id"), f"Missing definition_id for {raw}"
        assert by_name[raw].get("canonical_name") == canonical


@pytest.mark.asyncio
async def test_preserves_valid_existing_definition_id(catalog):
    router = ExerciseRouterService()
    running_outdoor = next(e for e in catalog if e["standard_name"] == "Running (Outdoor)")
    exercises = [{"name": "Friday 9k", "definition_id": running_outdoor["id"]}]

    resolved = await router.resolve_exercises(exercises, catalog=catalog, allow_llm=False)
    assert resolved[0]["definition_id"] == running_outdoor["id"]
    assert resolved[0]["canonical_name"] == "Running (Outdoor)"


@pytest.mark.asyncio
async def test_tier2_cheap_llm_fallback_for_ambiguous_name(catalog):
    mock_llm = MagicMock()
    mock_llm.ainvoke = AsyncMock(
        return_value=SimpleNamespace(content='{"matched_canonical_name": "Running (Outdoor)"}')
    )
    router = ExerciseRouterService(llm=mock_llm)
    exercises = [{"name": "Zone 2 pavement jog"}]

    # Force Tier 2 by using a phrase that doesn't hit Tier 1 exact/shorthand?
    # Note: "jog" matches Tier 1 shorthand; use an opaque nickname to exercise Tier 2.
    exercises = [{"name": "Morning cardio blaster"}]
    resolved = await router.resolve_exercises(exercises, catalog=catalog, allow_llm=True)

    mock_llm.ainvoke.assert_awaited_once()
    assert resolved[0]["canonical_name"] == "Running (Outdoor)"
    assert resolved[0]["match_method"] == "llm"
    assert resolved[0]["definition_id"] is not None


@pytest.mark.asyncio
async def test_1000_entry_adversarial_stress_benchmark(catalog):
    import random
    import time

    adversarial_cases = [
        ("bench press 3x8 80kg", "Barbell Flat Bench Press"),
        ("incline dumbell press", "Incline"),
        ("ohp", "Shoulder Press"),
        ("rdl", "Romanian Deadlift"),
        ("romanian deadlfit", "Romanian Deadlift"),
        ("conv dl", "Conventional Deadlift"),
        ("bulgarian split sqaut", "Bulgarian Split Squat"),
        ("lat pulldwon", "Pulldown"),
        ("pullups (bw)", "Pullup"),
        ("chinups", "Chin Up"),
        ("pushups", "Pushup"),
        ("1x machine row", "Single Arm Row"),
        ("cable flyes!!!", "Fly"),
        ("pec dec", "Pec Deck"),
        ("skullcrushers", "Skull"),
        ("facepulls", "Face Pull"),
        ("leg ext", "Leg Extension"),
        ("ham curl", "Leg Curl"),
        ("9k @ 4.58/km", "Running (Outdoor)"),
        ("treadmill 20min", "Running (Treadmill)"),
        ("peloton 45m", "Cycling (Stationary Bike)"),
        ("c2 2000m", "Rowing (Machine)"),
        ("laps in the pool", "Swimming"),
        ("dog walk 4k", "Walking (Outdoor)"),
        ("incline walk", "Walking (Treadmill)"),
        ("stairmaster 15m", "Stair Climber"),
        ("cross trainer", "Elliptical"),
        ("skipping 10 min", "Jump Rope"),
    ]
    negative_cases = ["asdfghjkl", "rest day", "took a nap", "protein shake", "???", ""]

    rng = random.Random(42)
    batch = []
    expected = []

    for _ in range(500):
        ex = rng.choice(catalog)
        name = ex["standard_name"]
        r = rng.random()
        if r < 0.25:
            mut = name.lower() + " 3x10"
        elif r < 0.5:
            mut = "  " + name.upper() + "  "
        elif r < 0.75 and len(name) > 5:
            i = rng.randint(1, len(name) - 3)
            mut = name[:i] + name[i + 1] + name[i] + name[i + 2 :]
        else:
            mut = name + " (heavy)"
        batch.append({"name": mut})
        expected.append(("mut", ex["standard_name"]))

    for _ in range(400):
        raw, exp = rng.choice(adversarial_cases)
        batch.append({"name": raw})
        expected.append(("adv", exp))

    for _ in range(100):
        batch.append({"name": rng.choice(negative_cases)})
        expected.append(("neg", None))

    router = ExerciseRouterService()
    t0 = time.perf_counter()
    resolved = await router.resolve_exercises(batch, catalog=catalog, allow_llm=False)
    elapsed_ms = (time.perf_counter() - t0) * 1000

    assert len(resolved) == 1000
    assert elapsed_ms < 5000  # Should finish well under 5s for 1000 entries

    mut_ok = sum(
        1 for item, (k, _) in zip(resolved, expected) if k == "mut" and item.get("definition_id")
    )
    adv_ok = sum(
        1
        for item, (k, exp) in zip(resolved, expected)
        if k == "adv" and item.get("canonical_name") and exp.lower() in item["canonical_name"].lower()
    )
    neg_ok = sum(
        1 for item, (k, _) in zip(resolved, expected) if k == "neg" and item.get("canonical_name") is None
    )

    assert mut_ok == 500
    assert adv_ok >= 390
    assert neg_ok == 100
