# backend/app/services/llm/workout_parser_service.py
import json
import re
import logging
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List, Optional, Tuple
from langchain_core.messages import SystemMessage, HumanMessage

import os
from app.services.llm.base import BaseLLMService
from app.services.cache.exercise_definitions import exercise_cache
from app.schemas.staging import ParsedWorkout, ParsedExercise, ParsedSet

logger = logging.getLogger(__name__)


def normalize_text(text: str) -> str:
    """Normalize text for fuzzy matching."""
    text = text.lower()
    text = re.sub(r"[^\w\s]", " ", text)
    return " ".join(text.split())


def load_credentials_from_env() -> Tuple[Any, Optional[str]]:
    """Helper to load google credentials from environment if available"""
    credentials_json = os.getenv("GOOGLE_APPLICATION_CREDENTIALS_JSON")
    project_id = os.getenv("GOOGLE_CLOUD_PROJECT")
    if credentials_json and project_id:
        try:
            from google.oauth2 import service_account
            credentials_info = json.loads(credentials_json)
            credentials = service_account.Credentials.from_service_account_info(
                credentials_info
            ).with_scopes(["https://www.googleapis.com/auth/cloud-platform"])
            return credentials, project_id
        except Exception as e:
            logger.warning(f"Could not load service account from JSON: {e}")
    return None, project_id


class WorkoutParserService(BaseLLMService):
    """
    LLM service to parse raw, unformatted workout notes (Apple Notes, scratchpad)
    into structured workout models with canonical exercise resolution.
    """

    def __init__(self, credentials=None, project_id=None):
        if not credentials:
            env_creds, env_proj = load_credentials_from_env()
            credentials = credentials or env_creds
            project_id = project_id or env_proj

        self.model_name = "gemini-2.5-flash"
        self.temperature = 0.1
        self.streaming = False
        self.credentials = credentials
        self.project_id = project_id
        self.model_kwargs = {}
        self.llm = None

        if credentials and project_id:
            try:
                super().__init__(
                    model_name="gemini-2.5-flash",
                    temperature=0.1,
                    streaming=False,
                    credentials=credentials,
                    project_id=project_id,
                )
            except Exception as e:
                logger.warning(f"Could not initialize ChatGoogleGenerativeAI: {e}")
                self.llm = None
        else:
            logger.info("Google Cloud credentials not found; WorkoutParserService using rule-based parsing")

    def _resolve_relative_date_fallback(
        self, raw_text: str, ref_dt: datetime
    ) -> datetime:
        """Rule-based date resolver fallback for relative tokens."""
        lower = raw_text.lower()
        target_dt = ref_dt

        if "yesterday" in lower or "last night" in lower:
            target_dt = ref_dt - timedelta(days=1)
        elif "2 days ago" in lower:
            target_dt = ref_dt - timedelta(days=2)
        elif "3 days ago" in lower:
            target_dt = ref_dt - timedelta(days=3)

        # Check for day of the week (e.g., 'on tuesday', 'last monday')
        days = [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
        ]
        for idx, day in enumerate(days):
            if day in lower:
                # Calculate days back to that day
                current_weekday = ref_dt.weekday()
                delta_days = (current_weekday - idx) % 7
                if delta_days == 0 and "last " in lower:
                    delta_days = 7
                target_dt = ref_dt - timedelta(days=delta_days)
                break

        return target_dt

    EQUIPMENT_WORDS = {
        "barbell", "dumbbell", "machine", "cable", "smith", "seated",
        "standing", "lying", "assisted", "weighted", "bodyweight"
    }

    @staticmethod
    def stem_word(w: str) -> str:
        w = w.lower()
        if w in ("flye", "flyes"):
            return "fly"
        if w.endswith("ches"):
            return w[:-2]  # crunches -> crunch
        if w.endswith("sses"):
            return w[:-2]  # presses -> press
        if w.endswith("s") and len(w) > 3 and not w.endswith("ss"):
            return w[:-1]  # shrugs -> shrug, curls -> curl
        return w

    @classmethod
    def normalize_exercise(cls, name: str) -> List[str]:
        name = name.lower().strip()
        # Clean trailing unmatched paren or punctuation
        if name.endswith(")") and "(" not in name:
            name = name.rstrip(")").strip()
        if name.startswith("(") and ")" not in name:
            name = name.lstrip("(").strip()

        # Direct common gym shorthand substitutions
        if re.match(r"^bench(\s+press)?$", name):
            return ["barbell", "flat", "bench", "press"]
        if re.match(r"^shrugs?$", name):
            return ["barbell", "shrug"]
        if re.search(r"\bassisted\s+dips?\b", name):
            return ["assisted", "machine", "dip"]
        if re.search(r"\b(outdoor\s+run|road\s+run|trail\s+run)\b", name):
            return ["running", "outdoor"]
        if re.match(r"^run(ning)?$", name):
            return ["running", "outdoor"]
        if re.search(r"\btreadmill(\s+run)?\b", name):
            return ["running", "treadmill"]

        name = re.sub(r"\b1x\b", "single arm", name)
        name = re.sub(r"\b1 arm\b", "single arm", name)
        name = re.sub(r"\bconv dl\b", "conventional deadlift", name)
        name = re.sub(r"\brdl\b", "romanian deadlift", name)
        name = re.sub(r"\bohp\b", "overhead press", name)
        name = re.sub(r"\bpec dec\b", "pec deck", name)
        name = re.sub(r"\bdip machine\b", "plate loaded seated dip", name)
        name = re.sub(r"\bseated dip\b", "plate loaded seated dip", name)
        name = re.sub(r"\bmachine flye?s?\b", "machine flat chest fly", name)
        words = re.findall(r"\b\w+\b", name)
        return [cls.stem_word(w) for w in words]

    @classmethod
    def match_score(cls, raw_name: str, cand_name: str) -> float:
        raw_tokens = set(cls.normalize_exercise(raw_name))
        cand_tokens = set(cls.normalize_exercise(cand_name))

        # Core tokens (non-equipment)
        raw_core = raw_tokens - cls.EQUIPMENT_WORDS
        cand_core = cand_tokens - cls.EQUIPMENT_WORDS

        # Must share at least one core token if raw has core tokens
        if raw_core and not (raw_core & cand_core):
            return 0.0

        overlap = len(raw_tokens & cand_tokens)
        core_overlap = len(raw_core & cand_core)

        score = (overlap / max(len(raw_tokens), len(cand_tokens))) + (core_overlap * 0.5)

        # Strongly penalize decline/incline if user just said 'bench' or did not specify
        if "decline" in cand_tokens and "decline" not in raw_tokens:
            score -= 0.6
        if "incline" in cand_tokens and "incline" not in raw_tokens:
            score -= 0.4
        if "flat" in cand_tokens and ("bench" in raw_tokens or "flat" in raw_tokens):
            score += 0.3

        return score

    async def _match_exercises(
        self, exercises: List[Dict[str, Any]]
    ) -> List[Dict[str, Any]]:
        """
        Matches raw exercise names to canonical exercise definitions from cache.
        """
        try:
            cached = await exercise_cache.get_all_exercises()
            if not cached:
                logger.warning("Exercise cache is empty; skipping canonical matching")
                return exercises

            # Build lookup maps
            exact_map = {}
            id_by_name = {}
            for ex in cached:
                std_name = ex.get("standard_name", "")
                ex_id = ex.get("id")
                id_by_name[std_name] = ex_id
                norm_std = normalize_text(std_name)
                exact_map[norm_std] = (ex_id, std_name)

                aliases = ex.get("aliases") or []
                for alias in aliases:
                    if alias:
                        exact_map[normalize_text(alias)] = (ex_id, std_name)

            for ex_dict in exercises:
                # Clean trailing unmatched paren in exercise_name
                raw_name = ex_dict.get("exercise_name", "")
                if raw_name.endswith(")") and "(" not in raw_name:
                    raw_name = raw_name.rstrip(")").strip()
                    ex_dict["exercise_name"] = raw_name

                # 1. If LLM already provided a valid matched_canonical_name from the catalog
                suggested_canonical = ex_dict.get("matched_canonical_name")
                if suggested_canonical and suggested_canonical in id_by_name:
                    ex_dict["definition_id"] = id_by_name[suggested_canonical]
                    ex_dict["matched_canonical_name"] = suggested_canonical
                    continue

                norm_raw = normalize_text(raw_name)

                # 2. Exact standard name match
                if norm_raw in exact_map:
                    ex_id, std_name = exact_map[norm_raw]
                    ex_dict["definition_id"] = ex_id
                    ex_dict["matched_canonical_name"] = std_name
                    continue

                # 3. Intelligent fuzzy matching score
                best_match = None
                best_score = 0.6  # Minimum confidence threshold

                for cand in cached:
                    std_name = cand.get("standard_name", "")
                    score = self.match_score(raw_name, std_name)
                    if score > best_score:
                        best_score = score
                        best_match = (cand.get("id"), std_name)

                if best_match:
                    ex_dict["definition_id"] = best_match[0]
                    ex_dict["matched_canonical_name"] = best_match[1]

            return exercises

        except Exception as e:
            logger.error(f"Error matching canonical exercises: {e}", exc_info=True)
            return exercises

    async def parse_workout_text(
        self,
        raw_text: str,
        reference_timestamp: Optional[str] = None,
        user_timezone: Optional[str] = "UTC",
        is_imperial: bool = False,
    ) -> ParsedWorkout:
        """
        Parses raw text into a ParsedWorkout object.
        """
        # Parse reference timestamp
        if reference_timestamp:
            try:
                ref_dt = datetime.fromisoformat(reference_timestamp.replace("Z", "+00:00"))
            except Exception:
                ref_dt = datetime.now(timezone.utc)
        else:
            ref_dt = datetime.now(timezone.utc)

        ref_str = ref_dt.strftime("%Y-%m-%d %H:%M:%S UTC (%A)")

        # Load canonical exercise list to supply to prompt
        cached_exercises = await exercise_cache.get_all_exercises()
        canonical_names = [e["standard_name"] for e in cached_exercises] if cached_exercises else []

        prompt_system = (
            "You are an expert fitness data parser for the Volc strength training app.\n"
            "Your job is to parse raw user notes (from Apple Notes, messaging, scratchpads, etc.) into structured workout JSON.\n"
            f"Reference datetime: {ref_str}. User timezone: {user_timezone}. User preferred unit: {'lbs' if is_imperial else 'kg'}.\n\n"
            "Rules:\n"
            "1. Resolve relative dates (e.g. 'Yesterday', 'Tue night', 'today at 5pm') relative to the reference datetime. "
            "Output `workout_timestamp` in ISO 8601 UTC format (e.g. '2026-09-26T17:00:00Z').\n"
            "2. Infer an appropriate `name` for the workout strictly in the format '{Muscle Group(s)} Workout' (e.g., 'Chest & Back Workout', 'Chest & Triceps Workout', 'Push Workout', 'Legs Workout', 'Upper Body Workout', 'Back & Biceps Workout'). NEVER return generic 'Workout'.\n"
            "3. Extract all exercises in order. For each exercise:\n"
            "   - `exercise_name`: The recognized name of the movement as written or standardized.\n"
            "   - `matched_canonical_name`: The EXACT standard name selected from the available exercises list below, or null if no appropriate match.\n"
            "   - `order_index`: 0-indexed order of the exercise.\n"
            "   - `notes`: Any specific notes mentioned for that exercise (e.g. 'first time trying conv', '(Wide grip)', '1x / single arm', 'dropset into...'). NEVER drop user notes or form cues!\n"
            "   - `sets`: Array of sets. For each set:\n"
            "     - `set_number`: 1, 2, 3...\n"
            "     - `weight`: Numeric weight value (float or int). If bodyweight without added weight, set to null or 0.\n"
            "     - `reps`: Number of repetitions (int).\n"
            "     - `rpe`: Rate of perceived exertion 1-10 if noted (e.g., '@ 8', 'rpe 9').\n"
            "     - `duration`: Duration in seconds if time-based (e.g., '60s plank' -> 60, '30 min run' -> 1800). If running pace is provided (e.g., '@ 5.15/km' or '@ 5:15/km') and distance is known, compute total duration in seconds (distance * pace_in_seconds, e.g., 7km @ 5:15/km = 7 * 315s = 2205 seconds).\n"
            "     - `distance`: Distance in KILOMETERS (float or int, e.g., '7k run' -> 7.0, '5km' -> 5.0, '10k' -> 10.0, '5 miles' -> 8.05 if metric or 5.0 if imperial). CRITICAL: Distance in Volc is ALWAYS in km (or miles if imperial preference). NEVER output meters like 7000 or 5000!\n"
            "4. Gym Shorthand & Slang Mappings:\n"
            "   - 'conv dl' / 'conventional' -> 'Barbell Conventional Deadlift'. 'rdl' -> 'Barbell Romanian Deadlift'.\n"
            "   - 'bench' without qualification -> 'Barbell Flat Bench Press' (NEVER default to decline or incline).\n"
            "   - '1x machine row', '1x row', '1 arm row' indicates unilateral / single-arm execution -> match 'Machine Single Arm Row' and preserve '1x / single arm' in notes.\n"
            "   - 'dip machine' / 'seated dip' -> 'Plate Loaded Seated Dip' (seated plate-loaded machine, NOT assisted dip).\n"
            "   - 'shrugs' -> 'Barbell Shrug' or 'Dumbbell Shrug'.\n"
            "   - 'machine flye' / 'machine fly' / 'pec deck' -> 'Machine Flat Chest Fly' (NEVER match to crunch or core movements!).\n"
            "   - 'run' / 'outdoor run' / 'road run' -> 'Running (Outdoor)' (NEVER leave trailing or unmatched parentheses like 'outdoor run)').\n"
            "   - 'treadmill' / 'treadmill run' -> 'Running (Treadmill)'.\n"
            "   - 'dropset into 15x6' -> parse each weight/rep segment as a set and include 'dropset' in notes.\n"
            "5. Expand compact notations:\n"
            "   - '3x8 @ 80kg' -> 3 separate sets each with reps=8, weight=80\n"
            "   - '100 x 5, 5, 5' -> 3 sets with weight=100 and reps=5\n"
            "   - '135x10, 185x8, 205x6' -> 3 sets with progressive weights/reps\n"
            "   - '80x12 100x12, 115x9' -> 3 sets: 80x12, 100x12, 115x9\n"
            "6. Determine `detected_unit`: 'lbs' or 'kg' based on explicit annotations in the text or default to user preference.\n\n"
            f"AVAILABLE CANONICAL EXERCISES IN VOLC:\n{json.dumps(canonical_names)}\n\n"
            "Output MUST be strict, valid JSON with NO explanation or markdown ticks, matching this schema:\n"
            "{\n"
            '  "name": "Upper Body Workout",\n'
            '  "workout_timestamp": "2026-09-26T17:00:00Z",\n'
            '  "notes": null,\n'
            '  "detected_unit": "kg",\n'
            '  "exercises": [\n'
            "    {\n"
            '      "exercise_name": "Bench Press",\n'
            '      "matched_canonical_name": "Barbell Flat Bench Press",\n'
            '      "order_index": 0,\n'
            '      "notes": null,\n'
            '      "sets": [\n'
            '        { "set_number": 1, "weight": 80.0, "reps": 8, "rpe": null, "duration": null, "distance": null }\n'
            "      ]\n"
            "    }\n"
            "  ]\n"
            "}"
        )

        user_content = f"Raw Workout Text:\n\"\"\"\n{raw_text}\n\"\"\""

        messages = [
            SystemMessage(content=prompt_system),
            HumanMessage(content=user_content),
        ]

        parsed_data = None
        if self.llm is not None:
            try:
                response = await self.invoke(messages)
                raw_output = response.content if hasattr(response, "content") else str(response)

                # Strip markdown fences if present
                cleaned = raw_output.strip()
                if cleaned.startswith("```"):
                    cleaned = re.sub(r"^```[a-zA-Z]*\n?", "", cleaned)
                    cleaned = re.sub(r"\n?```$", "", cleaned)
                cleaned = cleaned.strip()

                parsed_data = json.loads(cleaned)

            except Exception as e:
                logger.error(f"LLM parsing failed or produced invalid JSON: {e}", exc_info=True)
                # Fallback to rule-based parser
                parsed_data = self._fallback_regex_parse(raw_text, ref_dt, is_imperial)
        else:
            parsed_data = self._fallback_regex_parse(raw_text, ref_dt, is_imperial)

        # Validate timestamp
        workout_ts = parsed_data.get("workout_timestamp")
        if not workout_ts:
            fallback_dt = self._resolve_relative_date_fallback(raw_text, ref_dt)
            workout_ts = fallback_dt.isoformat()
            parsed_data["workout_timestamp"] = workout_ts

        # Exercise canonical matching pass and cardio sanitization
        raw_exercises = parsed_data.get("exercises", [])

        # Extract pace from raw_text or exercise notes
        pace_match = re.search(
            r"@?\s*(\d{1,2})[:.](\d{2})\s*(?:/|per\s*)(?:km|k\b|mi|mile)",
            raw_text,
            re.IGNORECASE,
        )
        pace_sec = None
        pace_str = None
        if pace_match:
            p_min = int(pace_match.group(1))
            p_sec = int(pace_match.group(2))
            pace_sec = p_min * 60 + p_sec
            pace_str = f"Pace: {p_min}:{p_sec:02d}/km"

        for ex_dict in raw_exercises:
            ex_name = ex_dict.get("exercise_name", "")
            if ex_name.endswith(")") and "(" not in ex_name:
                ex_name = ex_name.rstrip(")").strip()
                ex_dict["exercise_name"] = ex_name

            is_cardio = any(
                term in ex_name.lower()
                for term in ["run", "jog", "treadmill", "sprint", "cardio", "walk"]
            ) or (ex_dict.get("matched_canonical_name") and "running" in ex_dict["matched_canonical_name"].lower())

            if is_cardio and pace_str:
                cur_notes = ex_dict.get("notes") or ""
                if "pace" not in cur_notes.lower():
                    ex_dict["notes"] = f"{cur_notes}; {pace_str}".strip("; ") if cur_notes else pace_str

            for s in ex_dict.get("sets", []):
                # Sanitize distance: if >= 500, user wrote meters -> convert to km
                if s.get("distance") is not None:
                    try:
                        d_val = float(s["distance"])
                        if d_val >= 500:
                            d_val = d_val / 1000.0
                        s["distance"] = round(d_val, 2)
                    except (ValueError, TypeError):
                        pass

                # If duration is missing and distance & pace are known, calculate duration
                if (s.get("duration") is None or s.get("duration") == 0) and s.get("distance") and pace_sec:
                    s["duration"] = int(round(float(s["distance"]) * pace_sec))

                # For running / cardio exercises, reps should be null (not 10 or 0)
                if is_cardio:
                    s["reps"] = None

        matched_exercises = await self._match_exercises(raw_exercises)
        parsed_data["exercises"] = matched_exercises

        return ParsedWorkout(**parsed_data)

    def _extract_sets_into_exercise(self, text: str, exercise: Dict[str, Any]):
        """Helper to extract sets from a text string into an exercise dict."""
        weight_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|lbs|lb)", text, re.IGNORECASE)
        default_weight = float(weight_match.group(1)) if weight_match else None

        # Look for compact multiple sets: e.g., "135x10, 185x8, 205x6" or "15x12, 20x10, 20x8"
        pair_matches = list(re.finditer(r"(\d+(?:\.\d+)?)\s*(?:x|\*)\s*(\d+)", text, re.IGNORECASE))
        if len(pair_matches) > 1:
            for m in pair_matches:
                n1, n2 = float(m.group(1)), int(m.group(2))
                exercise["sets"].append({
                    "set_number": len(exercise["sets"]) + 1,
                    "weight": n1,
                    "reps": n2,
                    "rpe": None,
                    "duration": None,
                    "distance": None,
                })
            return

        # Look for standard "3x8 @ 80kg" or "3x8" or "80kg 3x8"
        set_match = re.search(r"(\d+)\s*(?:x|\*)\s*(\d+)(?:\s*(?:@|at)\s*(\d+(?:\.\d+)?))?", text, re.IGNORECASE)
        rpe_match = re.search(r"(?:rpe|@)\s*(\d+(?:\.\d+)?)", text, re.IGNORECASE)
        rpe_val = float(rpe_match.group(1)) if rpe_match else None

        if set_match:
            num_sets = int(set_match.group(1))
            reps = int(set_match.group(2))
            wt = None
            if set_match.group(3):
                wt = float(set_match.group(3))
            elif weight_match:
                wt = float(weight_match.group(1))

            start_num = len(exercise["sets"]) + 1
            for s_idx in range(num_sets):
                exercise["sets"].append({
                    "set_number": start_num + s_idx,
                    "weight": wt,
                    "reps": reps,
                    "rpe": rpe_val,
                    "duration": None,
                    "distance": None,
                })
        else:
            reps_match = re.search(r"(\d+)\s*(?:reps?|r)", text, re.IGNORECASE)
            reps = int(reps_match.group(1)) if reps_match else 10
            wt = float(weight_match.group(1)) if weight_match else None
            exercise["sets"].append({
                "set_number": len(exercise["sets"]) + 1,
                "weight": wt,
                "reps": reps,
                "rpe": rpe_val,
                "duration": None,
                "distance": None,
            })

    def _fallback_regex_parse(
        self, raw_text: str, ref_dt: datetime, is_imperial: bool
    ) -> Dict[str, Any]:
        """
        Deterministic regex parser as a fallback in case LLM is unavailable.
        """
        fallback_dt = self._resolve_relative_date_fallback(raw_text, ref_dt)
        lines = [line.strip() for line in raw_text.split("\n") if line.strip()]

        exercises = []
        current_exercise = None
        order_index = 0
        detected_unit = "lbs" if "lb" in raw_text.lower() else "kg"
        workout_name = "Full Body Workout"

        for line in lines:
            line = line.strip()
            if not line:
                continue
            lower_line = line.lower()

            # 1. Check if first line is a title / session label
            if not exercises and any(kw in lower_line for kw in ["day", "push", "pull", "leg", "workout", "upper", "lower", "full body", "yesterday", "today"]):
                if not re.search(r"\d+\s*(?:x|\*)\s*\d+", line):
                    cleaned_title = re.sub(
                        r"^(yesterday|today|last night|\w+day|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[-:]?\s*",
                        "",
                        line,
                        flags=re.IGNORECASE,
                    ).strip()
                    if cleaned_title:
                        workout_name = f"{cleaned_title.title()} Workout" if "workout" not in cleaned_title.lower() else cleaned_title.title()
                    continue

            # Extract notes in parentheses or dropset cues
            notes_found = []
            paren_match = re.search(r"\(([^)]+)\)", line)
            if paren_match:
                notes_found.append(paren_match.group(1).strip())
                line = re.sub(r"\([^)]+\)", "", line).strip()

            if "dropset" in lower_line:
                notes_found.append("dropset")

            # Check for distance cardio: e.g. "7k run @ 5.15/km" or "5km run" or "3 mile run"
            cardio_dist_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:k\b|km\b|miles?\b|mi\b)", line, re.IGNORECASE)
            if cardio_dist_match and any(w in lower_line for w in ["run", "jog", "treadmill", "walk", "sprint"]):
                dist_val = float(cardio_dist_match.group(1))
                ex_name = "Running (Outdoor)"
                if "treadmill" in lower_line:
                    ex_name = "Running (Treadmill)"

                pace_m = re.search(r"@?\s*(\d{1,2})[:.](\d{2})\s*(?:/|per\s*)(?:km|k\b|mi|mile)", line, re.IGNORECASE)
                duration_sec = None
                if pace_m:
                    p_min, p_sec = int(pace_m.group(1)), int(pace_m.group(2))
                    notes_found.append(f"Pace: {p_min}:{p_sec:02d}/km")
                    duration_sec = int(round(dist_val * (p_min * 60 + p_sec)))

                current_exercise = {
                    "exercise_name": ex_name,
                    "matched_canonical_name": ex_name,
                    "order_index": order_index,
                    "notes": "; ".join(notes_found) if notes_found else None,
                    "sets": [
                        {
                            "set_number": 1,
                            "weight": None,
                            "reps": None,
                            "rpe": None,
                            "duration": duration_sec,
                            "distance": dist_val,
                        }
                    ],
                }
                exercises.append(current_exercise)
                order_index += 1
                workout_name = "Running Workout"
                continue

            # Check if line contains an exercise name followed by sets on the SAME line:
            # e.g. "Conv dl - 120x8, 130x5" or "Bench 60x10, 80x10" or "1x machine row 40x12"
            set_start = re.search(r"[-:]?\s*(\d+(?:\.\d+)?\s*(?:x|\*)\s*\d+.*)$", line, re.IGNORECASE)

            if set_start and len(line[:set_start.start()].strip()) > 1:
                ex_name_raw = line[:set_start.start()].strip().rstrip("-: ")
                sets_raw = set_start.group(1).strip()

                if re.search(r"\b1x\b|\b1\s*arm\b|\bsingle\s*arm\b", ex_name_raw, re.IGNORECASE):
                    notes_found.append("1x / Single arm")
                    ex_name_raw = re.sub(r"\b1x\b|\b1\s*arm\b|\bsingle\s*arm\b", "", ex_name_raw, flags=re.IGNORECASE).strip()

                current_exercise = {
                    "exercise_name": ex_name_raw,
                    "order_index": order_index,
                    "notes": "; ".join(notes_found) if notes_found else None,
                    "sets": [],
                }
                exercises.append(current_exercise)
                order_index += 1
                self._extract_sets_into_exercise(sets_raw, current_exercise)
                continue

            # Colon format: "Bench Press: 80kg 3x8"
            if ":" in line:
                parts = line.split(":", 1)
                ex_name = re.sub(r"^[-*#\d\.]+\s*", "", parts[0]).strip()
                sets_part = parts[1].strip()

                if re.search(r"\b1x\b|\b1\s*arm\b|\bsingle\s*arm\b", ex_name, re.IGNORECASE):
                    notes_found.append("1x / Single arm")
                    ex_name = re.sub(r"\b1x\b|\b1\s*arm\b|\bsingle\s*arm\b", "", ex_name, flags=re.IGNORECASE).strip()

                current_exercise = {
                    "exercise_name": ex_name,
                    "order_index": order_index,
                    "notes": "; ".join(notes_found) if notes_found else None,
                    "sets": [],
                }
                exercises.append(current_exercise)
                order_index += 1
                self._extract_sets_into_exercise(sets_part, current_exercise)
                continue

            # Standalone set line belonging to current exercise
            set_match = re.search(r"\d+\s*(?:x|\*)\s*\d+", line, re.IGNORECASE)
            if set_match and current_exercise:
                self._extract_sets_into_exercise(line, current_exercise)
                if notes_found and not current_exercise.get("notes"):
                    current_exercise["notes"] = "; ".join(notes_found)
            elif not set_match and len(line) > 2 and not line.startswith("@"):
                ex_name = re.sub(r"^[-*#\d\.]+\s*", "", line).strip()
                if re.search(r"\b1x\b|\b1\s*arm\b|\bsingle\s*arm\b", ex_name, re.IGNORECASE):
                    notes_found.append("1x / Single arm")
                    ex_name = re.sub(r"\b1x\b|\b1\s*arm\b|\bsingle\s*arm\b", "", ex_name, flags=re.IGNORECASE).strip()

                current_exercise = {
                    "exercise_name": ex_name,
                    "order_index": order_index,
                    "notes": "; ".join(notes_found) if notes_found else None,
                    "sets": [],
                }
                exercises.append(current_exercise)
                order_index += 1

        if not exercises:
            exercises.append({
                "exercise_name": "Workout Exercise",
                "order_index": 0,
                "notes": raw_text[:100],
                "sets": [
                    {
                        "set_number": 1,
                        "weight": None,
                        "reps": 10,
                        "rpe": None,
                        "duration": None,
                        "distance": None,
                    }
                ],
            })

        return {
            "name": workout_name,
            "workout_timestamp": fallback_dt.isoformat(),
            "notes": raw_text,
            "detected_unit": detected_unit,
            "exercises": exercises,
        }
