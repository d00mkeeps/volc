from difflib import SequenceMatcher
import json
import logging
import re
from typing import Any, Dict, List, Optional, Set, Tuple

from app.services.cache.exercise_definitions import exercise_cache

logger = logging.getLogger(__name__)

EQUIPMENT_WORDS = {
    "barbell", "dumbbell", "machine", "cable", "smith", "seated",
    "standing", "lying", "assisted", "weighted", "bodyweight",
}

# Cardio / pace patterns that map directly to canonical cardio tokens
_CARDIO_PATTERNS: List[Tuple[re.Pattern, List[str]]] = [
    (re.compile(r"\b(incline\s+walk|treadmill\s+walk)\b"), ["walking", "treadmill"]),
    (re.compile(r"\btreadmill\b"), ["running", "treadmill"]),
    (re.compile(r"\b(\d+\s*k|km|mile|mi|tempo|easy|long|interval)?\s*(outdoor\s+)?(run|running|jog|jogging)\b"), ["running", "outdoor"]),
    (re.compile(r"\b\d+(\.\d+)?\s*(k|km|mi|mile)\b.*@\s*\d+[:.]\d+\s*/\s*(km|mi)\b"), ["running", "outdoor"]),
    (re.compile(r"\b(stationary\s+bike|spin(\s+bike)?|peloton|wattbike|exercise\s+bike)\b"), ["cycling", "stationary", "bike"]),
    (re.compile(r"\b(outdoor\s+ride|road\s+bike|cycling|bike\s+ride)\b"), ["cycling", "outdoor"]),
    (re.compile(r"\b(erg|rowing\s+machine|concept2|c2(\s+\d+m|\s+row)?)\b"), ["rowing", "machine"]),
    (re.compile(r"\b(outdoor\s+row|scull)\b"), ["rowing", "outdoor"]),
    (re.compile(r"\b(swim|swimming|laps|pool)\b"), ["swimming"]),
    (re.compile(r"\b(hike|hiking|trail\s+walk)\b"), ["hiking"]),
    (re.compile(r"\b(walk|walking)\b"), ["walking", "outdoor"]),
    (re.compile(r"\b(stair\s*climber|stairmaster|stepmill)\b"), ["stair", "climber"]),
    (re.compile(r"\b(elliptical|cross\s*trainer)\b"), ["elliptical"]),
    (re.compile(r"\b(jump\s*rope|skipping)\b"), ["jump", "rope"]),
]

# Ensure treadmill run beats treadmill walk when "run" is present
_TREADMILL_RUN_RE = re.compile(r"\btreadmill\b.*\b(run|jog|sprint)\b|\b(run|jog|sprint)\b.*\btreadmill\b|\btreadmill\b$")


def _normalize_text(text: str) -> str:
    text = text.lower()
    text = re.sub(r"[^\w\s]", " ", text)
    return " ".join(text.split())


def _clean_noise(raw_name: str) -> str:
    s = raw_name.lower().strip()
    # Strip trailing sets/reps/weight annotations like "3x10", "3x8 80kg", "(heavy)", "(bw)"
    s = re.sub(r"\((heavy|light|bw|bodyweight|warm\s*up|warmup|drop\s*set)\)", " ", s)
    s = re.sub(r"\b\d+\s*[x×]\s*\d+(\s*\d+(\.\d+)?\s*(kg|lbs?|lb))?\b", " ", s)
    s = re.sub(r"\b\d+(\.\d+)?\s*(kg|lbs?|lb)\b", " ", s)
    s = re.sub(r"[!?,;]+", " ", s)
    if s.endswith(")") and "(" not in s:
        s = s.rstrip(")").strip()
    if s.startswith("(") and ")" not in s:
        s = s.lstrip("(").strip()
    return " ".join(s.split())


def _stem_word(w: str) -> str:
    w = w.lower()
    if w in ("flye", "flyes"):
        return "fly"
    if w in ("dumbell", "dumbells"):
        return "dumbbell"
    if w.endswith("ches"):
        return w[:-2]
    if w.endswith("sses"):
        return w[:-2]
    if w.endswith("s") and len(w) > 3 and not w.endswith("ss"):
        return w[:-1]
    return w


def _normalize_exercise(name: str, is_raw: bool = False) -> List[str]:
    s = _clean_noise(name) if is_raw else name.lower().strip()
    if not s:
        return []

    if is_raw:
        if _TREADMILL_RUN_RE.search(s):
            return ["running", "treadmill"]
        for pattern, tokens in _CARDIO_PATTERNS:
            if pattern.search(s):
                return tokens

    if re.match(r"^bench(\s+press)?$", s):
        return ["barbell", "flat", "bench", "press"]
    if re.match(r"^shrugs?$", s):
        return ["barbell", "shrug"]
    if re.search(r"\bassisted\s+dips?\b", s):
        return ["assisted", "machine", "dip"]
    if re.match(r"^(ohp|overhead\s+press|military\s+press)$", s):
        return ["barbell", "standing", "shoulder", "press"]

    # Inline gym-slang normalization (preserves surrounding modifiers like wide, weighted, dumbbell, etc.)
    s = re.sub(r"\b1x\b", "single arm", s)
    s = re.sub(r"\b1 arm\b", "single arm", s)
    s = re.sub(r"\bconv dl\b", "conventional deadlift", s)
    s = re.sub(r"\brdl\b", "romanian deadlift", s)
    s = re.sub(r"\bohp\b", "shoulder press", s)
    s = re.sub(r"\bpec dec\b", "pec deck", s)
    s = re.sub(r"\bdip machine\b", "plate loaded seated dip", s)
    s = re.sub(r"\bseated dip\b", "plate loaded seated dip", s)
    s = re.sub(r"\bmachine flye?s?\b", "machine flat chest fly", s)
    s = re.sub(r"\bpull\s*-\s*ups?\b|\bpullups?\b", "pullup", s)
    s = re.sub(r"\bpush\s*-\s*ups?\b|\bpushups?\b", "pushup", s)
    s = re.sub(r"\bchin\s*-\s*ups?\b|\bchinups?\b", "chin up", s)
    s = re.sub(r"\bface\s*pulls?\b", "face pull", s)
    s = re.sub(r"\bleg\s+ext\b", "leg extension", s)
    s = re.sub(r"\bham(string)?\s+curls?\b", "leg curl", s)
    s = re.sub(r"\bskull\s*crushers?\b", "skullcrusher", s)
    s = re.sub(r"\bdb\b", "dumbbell", s)
    s = re.sub(r"\bbb\b", "barbell", s)

    words = re.findall(r"\b\w+\b", s)
    return [_stem_word(w) for w in words]


def _score_tokens(
    raw_tokens: Set[str],
    raw_core: Set[str],
    cand_tokens: Set[str],
    cand_core: Set[str],
) -> float:
    if raw_core and not (raw_core & cand_core):
        return 0.0

    overlap = len(raw_tokens & cand_tokens)
    core_overlap = len(raw_core & cand_core)
    raw_core_coverage = core_overlap / max(1, len(raw_core))
    score = (overlap / max(1, len(raw_tokens), len(cand_tokens))) + (core_overlap * 0.5) + (raw_core_coverage * 0.6)
    if len(raw_core) >= 2 and core_overlap < 2:
        score -= 0.7

    if "decline" in cand_tokens and "decline" not in raw_tokens:
        score -= 0.6
    if "incline" in cand_tokens and "incline" not in raw_tokens:
        score -= 0.4
    if "flat" in cand_tokens and ("bench" in raw_tokens or "flat" in raw_tokens):
        score += 0.3

    return score


class ExerciseRouterService:
    """
    Two-tier canonical exercise router:
      1. Fast deterministic matching (exact standard_name, aliases, shorthand + token overlap, typo rescue).
      2. Cheap LLM fallback (gemini-3.8-flash) only for ambiguous names when credentials exist.
    """

    def __init__(self, llm: Optional[Any] = None):
        self._llm = llm
        self._llm_initialized = llm is not None

    def _get_llm(self) -> Optional[Any]:
        if self._llm_initialized:
            return self._llm
        self._llm_initialized = True
        try:
            from app.services.llm.workout_parser_service import load_credentials_from_env

            credentials, project_id = load_credentials_from_env()
        except Exception:
            credentials, project_id = None, None
        if not (credentials and project_id):
            return None
        try:
            from langchain_google_genai import ChatGoogleGenerativeAI

            self._llm = ChatGoogleGenerativeAI(
                model="gemini-3.8-flash",
                temperature=0.0,
                credentials=credentials,
                project=project_id,
            )
        except Exception as exc:
            logger.warning(f"ExerciseRouterService LLM unavailable: {exc}")
            self._llm = None
        return self._llm

    async def _llm_route_ambiguous(
        self,
        raw_name: str,
        candidates: List[Dict[str, Any]],
    ) -> Optional[Tuple[str, str]]:
        llm = self._get_llm()
        if not llm or not candidates:
            return None

        raw_tokens = set(_normalize_exercise(raw_name, is_raw=True))
        raw_core = raw_tokens - EQUIPMENT_WORDS
        scored = sorted(
            candidates,
            key=lambda c: _score_tokens(
                raw_tokens,
                raw_core,
                set(_normalize_exercise(c.get("standard_name", ""))),
                set(_normalize_exercise(c.get("standard_name", ""))) - EQUIPMENT_WORDS,
            ),
            reverse=True,
        )
        top_names = [c["standard_name"] for c in scored[:35] if c.get("standard_name")]
        by_std = {c["standard_name"]: c["id"] for c in candidates if c.get("standard_name") and c.get("id")}

        prompt = (
            f"Map the user/AI exercise label \"{raw_name}\" to the single best canonical exercise name "
            f"from this list, or null if none fit:\n"
            + "\n".join(f"- {n}" for n in top_names)
            + '\nRespond ONLY with JSON: {"matched_canonical_name": "<exact name or null>"}'
        )
        try:
            try:
                from langchain_core.messages import HumanMessage, SystemMessage

                messages = [
                    SystemMessage(content="You route fitness exercise names to canonical IDs. Return strict JSON only."),
                    HumanMessage(content=prompt),
                ]
            except ImportError:
                messages = [
                    ("system", "You route fitness exercise names to canonical IDs. Return strict JSON only."),
                    ("human", prompt),
                ]

            resp = await llm.ainvoke(messages)
            content = getattr(resp, "content", "") or ""
            match = re.search(r"\{.*\}", content, re.DOTALL)
            if not match:
                return None
            parsed = json.loads(match.group(0))
            picked = parsed.get("matched_canonical_name")
            if picked and picked in by_std:
                return by_std[picked], picked
        except Exception as exc:
            logger.warning(f"ExerciseRouterService LLM fallback failed for '{raw_name}': {exc}")
        return None

    async def resolve_exercises(
        self,
        exercises: List[Dict[str, Any]],
        catalog: Optional[List[Dict[str, Any]]] = None,
        allow_llm: bool = True,
    ) -> List[Dict[str, Any]]:
        """
        Mutates/returns exercise dicts with `definition_id` and `canonical_name` populated
        whenever a canonical match is found.
        """
        if not exercises:
            return exercises

        defs = catalog if catalog is not None else await exercise_cache.get_all_exercises()
        if not defs:
            logger.warning("ExerciseRouterService: empty exercise catalog; skipping resolution")
            return exercises

        # Precompute catalog indices once per call
        by_id: Dict[str, str] = {}
        exact_map: Dict[str, Tuple[str, str]] = {}
        compact_map: Dict[str, Tuple[str, str]] = {}
        prepared: List[Tuple[str, str, Set[str], Set[str], str, str]] = []

        for d in defs:
            ex_id = d.get("id")
            std = d.get("standard_name")
            if not (ex_id and std):
                continue
            by_id[ex_id] = std
            exact_map[_normalize_text(std)] = (ex_id, std)
            compact = re.sub(r"[^a-z0-9]", "", std.lower())
            if compact:
                compact_map[compact] = (ex_id, std)
            for alias in d.get("aliases") or []:
                if alias:
                    exact_map[_normalize_text(alias)] = (ex_id, std)

            cand_tokens = set(_normalize_exercise(std))
            cand_core = cand_tokens - EQUIPMENT_WORDS
            compact_core = "".join(t for t in _normalize_exercise(std) if t not in EQUIPMENT_WORDS)
            prepared.append((ex_id, std, cand_tokens, cand_core, compact, compact_core))

        for ex in exercises:
            existing_id = ex.get("definition_id")
            if existing_id and existing_id in by_id:
                ex["canonical_name"] = by_id[existing_id]
                continue

            raw_name = (ex.get("name") or ex.get("exercise_name") or "").strip()
            if not raw_name:
                continue

            # Tier 1a: Exact standard_name or alias (also after noise cleaning)
            cleaned = _clean_noise(raw_name)
            for candidate_str in (_normalize_text(raw_name), _normalize_text(cleaned)):
                if candidate_str and candidate_str in exact_map:
                    ex_id, std = exact_map[candidate_str]
                    ex["definition_id"] = ex_id
                    ex["canonical_name"] = std
                    ex["match_method"] = "exact"
                    break
            if ex.get("definition_id"):
                continue

            # Tier 1b: Space-stripped exact match (catches split-space typos like "Band Glut eBridge")
            compact_raw = re.sub(r"[^a-z0-9]", "", cleaned)
            if compact_raw in compact_map:
                ex_id, std = compact_map[compact_raw]
                ex["definition_id"] = ex_id
                ex["canonical_name"] = std
                ex["match_method"] = "compact"
                continue

            # Tier 1c: Shorthand + token overlap scoring
            raw_tokens = set(_normalize_exercise(raw_name, is_raw=True))
            raw_core = raw_tokens - EQUIPMENT_WORDS
            best_id: Optional[str] = None
            best_std: Optional[str] = None
            best_score = 0.65
            for ex_id, std, cand_tokens, cand_core, _, _ in prepared:
                score = _score_tokens(raw_tokens, raw_core, cand_tokens, cand_core)
                if score > best_score:
                    best_score = score
                    best_id = ex_id
                    best_std = std

            if best_id and best_std:
                ex["definition_id"] = best_id
                ex["canonical_name"] = best_std
                ex["match_method"] = "rule"
                continue

            # Tier 1d: Typo rescue via SequenceMatcher on space-stripped full & core strings (>= 0.80)
            if len(compact_raw) >= 5:
                best_ratio = 0.80
                best_typo: Optional[Tuple[str, str]] = None
                for ex_id, std, _, _, compact_cand, compact_core in prepared:
                    for target_cmp, penalty in ((compact_cand, 0.0), (compact_core, 0.02)):
                        if not target_cmp:
                            continue
                        if abs(len(target_cmp) - len(compact_raw)) > max(3, len(compact_raw) // 3):
                            continue
                        ratio = SequenceMatcher(None, compact_raw, target_cmp).ratio() - penalty
                        if ratio > best_ratio:
                            best_ratio = ratio
                            best_typo = (ex_id, std)
                if best_typo:
                    ex["definition_id"], ex["canonical_name"] = best_typo
                    ex["match_method"] = "typo"
                    continue

            # Tier 2: Cheap LLM fallback for ambiguous names
            if allow_llm:
                routed = await self._llm_route_ambiguous(raw_name, defs)
                if routed:
                    ex["definition_id"], ex["canonical_name"] = routed
                    ex["match_method"] = "llm"

        return exercises


exercise_router = ExerciseRouterService()
