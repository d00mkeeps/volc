from app.services.db.base_service import BaseDBService
from app.services.db.workout_service import WorkoutService
from typing import Dict, List, Any, Tuple
import logging
from datetime import datetime, timedelta, timezone  # Add timezone import

logger = logging.getLogger(__name__)


class DashboardService(BaseDBService):
    """
    Service for handling dashboard analytics operations
    """

    # Static mapping of all known muscles to groups
    MUSCLE_MAPPING = {
        # Chest
        "chest": "Chest",
        # Arms
        "biceps": "Arms",
        "triceps": "Arms",
        "forearms": "Arms",
        # Shoulders
        "shoulders": "Shoulders",
        "rear_delts": "Shoulders",
        "rear delts": "Shoulders",
        # Back
        "back": "Back",
        "lats": "Back",
        "traps": "Back",
        "lower_back": "Back",
        "lower back": "Back",
        "upper_back": "Back",
        "upper back": "Back",
        "neck": "Back",
        # Legs
        "quadriceps": "Legs",
        "hamstrings": "Legs",
        "glutes": "Legs",
        "abductors": "Legs",
        "adductors": "Legs",
        "calves": "Legs",
        # Core
        "abs": "Core",
        "core": "Core",
        "obliques": "Core",
        "hip_flexors": "Core",
        "hip flexors": "Core",
        # Cardio
        "cardiovascular_system": "Cardio",
        "cardiovascular system": "Cardio",
        "cardio": "Cardio",
    }

    def __init__(self):
        super().__init__()
        self.workout_service = WorkoutService()

    async def get_dashboard_data(self, user_id: str, jwt_token: str) -> Dict[str, Any]:
        """
        Get dashboard analytics data for all timeframes
        """
        try:
            logger.info(f"Getting dashboard data for user: {user_id}")

            # Get 60 days of workout data using existing service
            workouts_result = await self.workout_service.get_user_workouts(
                user_id, jwt_token
            )

            if not workouts_result.get("success"):
                raise Exception(
                    f"Failed to get workouts: {workouts_result.get('error')}"
                )

            workouts = workouts_result["data"]

            # 🔍 STEP 1: Log raw workout data from service
            total_exercises = sum(len(w.get("workout_exercises", [])) for w in workouts)
            total_sets = sum(
                len(ex.get("workout_exercise_sets", []))
                for w in workouts
                for ex in w.get("workout_exercises", [])
            )
            logger.info(
                f"📊 STEP 1 - Raw from service: {len(workouts)} workouts, {total_exercises} exercises, {total_sets} sets"
            )

            # Filter to last 60 days - use UTC timezone-aware datetime
            sixty_days_ago = datetime.now(timezone.utc) - timedelta(days=60)
            recent_workouts = []

            logger.info(f"📅 Filtering workouts created after: {sixty_days_ago}")

            for w in workouts:
                workout_date_str = w["created_at"]
                # Parse datetime with timezone info
                workout_date = datetime.fromisoformat(
                    workout_date_str.replace("Z", "+00:00")
                )
                if workout_date >= sixty_days_ago:
                    recent_workouts.append(w)

            # 🔍 STEP 2: Log after 60-day filter
            filtered_exercises = sum(
                len(w.get("workout_exercises", [])) for w in recent_workouts
            )
            filtered_sets = sum(
                len(ex.get("workout_exercise_sets", []))
                for w in recent_workouts
                for ex in w.get("workout_exercises", [])
            )
            logger.info(
                f"📊 STEP 2 - After 60-day filter: {len(recent_workouts)} workouts, {filtered_exercises} exercises, {filtered_sets} sets"
            )

            logger.info(
                f"Processing {len(recent_workouts)} workouts for dashboard analytics"
            )

            # Process data for all timeframes
            dashboard_data = {
                "1week": self._calculate_timeframe_data(recent_workouts, 7),
                "2weeks": self._calculate_timeframe_data(recent_workouts, 14),
                "1month": self._calculate_timeframe_data(recent_workouts, 30),
                "2months": self._calculate_timeframe_data(recent_workouts, 60),
                "lastUpdated": datetime.now(timezone.utc).isoformat(),
            }

            # 🔍 STEP 3: Log final dashboard numbers
            for timeframe, data in dashboard_data.items():
                if timeframe != "lastUpdated":
                    total_muscle_sets = sum(m["sets"] for m in data["muscleBalance"])
                    logger.info(
                        f"📊 STEP 3 - {timeframe}: {data['consistency']['totalWorkouts']} workouts, muscle_sets: {total_muscle_sets}"
                    )

            logger.info(
                f"Successfully processed dashboard data for user: {user_id}  Final dashboard data structure: {dashboard_data}"
            )
            return await self.format_response(dashboard_data)

        except Exception as e:
            logger.error(f"Error getting dashboard data for user {user_id}: {str(e)}")
            return await self.handle_error("get_dashboard_data", e)

    def _calculate_timeframe_data(
        self, workouts: List[Dict], days: int
    ) -> Dict[str, Any]:
        """Calculate muscle balance and consistency for a specific timeframe"""
        # Use UTC timezone-aware datetime
        cutoff_date = datetime.now(timezone.utc) - timedelta(days=days)

        # Filter workouts for this timeframe
        timeframe_workouts = []
        for w in workouts:
            workout_date_str = w["created_at"]
            workout_date = datetime.fromisoformat(
                workout_date_str.replace("Z", "+00:00")
            )
            if workout_date >= cutoff_date:
                timeframe_workouts.append(w)

        # Calculate actual metrics (straight from DB)
        actual_workouts = len(timeframe_workouts)
        actual_exercises = sum(
            len(w.get("workout_exercises", [])) for w in timeframe_workouts
        )
        actual_sets = sum(
            len(ex.get("workout_exercise_sets", []))
            for w in timeframe_workouts
            for ex in w.get("workout_exercises", [])
        )

        return {
            "actualMetrics": {
                "workouts": actual_workouts,
                "exercises": actual_exercises,
                "sets": actual_sets,
            },
            "muscleBalance": self._calculate_muscle_balance(timeframe_workouts),
            "consistency": self._calculate_consistency(timeframe_workouts, days),
        }

    def _get_all_exercise_definitions(self) -> Tuple[Dict[str, List[str]], Dict[str, List[str]]]:
        """Get all exercise definitions in one query and cache primary muscles by id and name/alias"""
        try:
            admin_client = self.get_admin_client()
            result = (
                admin_client.table("exercise_definitions")
                .select("id, standard_name, aliases, primary_muscles")
                .execute()
            )

            if hasattr(result, "error") and result.error:
                logger.warning(
                    f"Error batch fetching definitions: {result.error.message}"
                )
                return {}, {}

            definitions_map = {}
            name_map = {}
            for row in result.data or []:
                definition_id = row.get("id")
                primary_muscles = row.get("primary_muscles", [])
                muscles_list = primary_muscles if isinstance(primary_muscles, list) else []
                if definition_id:
                    definitions_map[definition_id] = muscles_list

                std_name = (row.get("standard_name") or "").lower().strip()
                if std_name:
                    name_map[std_name] = muscles_list
                for alias in (row.get("aliases") or []):
                    if alias:
                        name_map[alias.lower().strip()] = muscles_list

            logger.info(f"Cached {len(definitions_map)} exercise definitions ({len(name_map)} name aliases)")
            return definitions_map, name_map

        except Exception as e:
            logger.warning(f"Could not batch fetch definitions: {str(e)}")
            return {}, {}

    def _calculate_muscle_balance(self, workouts: List[Dict]) -> List[Dict[str, Any]]:
        """Calculate muscle group balance from workouts"""
        muscle_sets = {}

        # Batch fetch all exercise definitions once
        definitions_map, name_map = self._get_all_exercise_definitions()

        for workout in workouts:
            for exercise in workout.get("workout_exercises", []):
                definition_id = exercise.get("definition_id")
                primary_muscles = []
                if definition_id:
                    primary_muscles = definitions_map.get(definition_id, [])

                # Fallback to name resolution if definition_id was missing
                if not primary_muscles and exercise.get("name"):
                    ex_name = exercise.get("name", "").lower().strip().rstrip(")")
                    primary_muscles = name_map.get(ex_name, [])
                    if not primary_muscles:
                        # Direct keyword fallback for running / cardio
                        if any(k in ex_name for k in ["run", "jog", "treadmill", "cardio", "sprint"]):
                            primary_muscles = ["cardiovascular_system"]

                set_count = len(exercise.get("workout_exercise_sets", []))

                # Calculate distance for cardio (guarding against meters >= 500)
                total_distance = sum(
                    (float(s.get("distance") or 0) / 1000.0 if float(s.get("distance") or 0) >= 500 else float(s.get("distance") or 0))
                    for s in exercise.get("workout_exercise_sets", [])
                    if s.get("distance") is not None
                )

                for muscle in primary_muscles:
                    muscle_group = self._map_muscle_to_group(muscle)
                    if muscle_group != "Other":
                        if muscle_group not in muscle_sets:
                            muscle_sets[muscle_group] = 0

                        # For Cardio, use total distance in km if logged, otherwise set_count
                        if muscle_group == "Cardio":
                            cardio_val = total_distance if total_distance > 0 else set_count
                            muscle_sets[muscle_group] += cardio_val
                        else:
                            muscle_sets[muscle_group] += set_count  # ✅ Full count

        # ✅ Ensure all muscle groups have at least 1 set
        all_muscle_groups = set(self.MUSCLE_MAPPING.values())
        for group in all_muscle_groups:
            if group not in muscle_sets:
                muscle_sets[group] = 1
            elif muscle_sets[group] == 0:
                muscle_sets[group] = 1

        # Convert to list format
        return [
            {"muscle": group, "sets": round(sets)}
            for group, sets in sorted(
                muscle_sets.items(), key=lambda x: x[1], reverse=True
            )
            if sets > 0  # This condition is now always true since min is 1
        ]

    def _calculate_consistency(self, workouts: List[Dict], days: int) -> Dict[str, Any]:
        # Get unique workout dates (for calendar display)
        workout_dates = set()
        for workout in workouts:
            workout_date_str = workout["created_at"]
            workout_date = datetime.fromisoformat(
                workout_date_str.replace("Z", "+00:00")
            ).date()
            workout_dates.add(workout_date)

        # Calculate metrics
        total_workouts = len(workouts)  # ✅ Count actual workouts, not unique dates

        # Return actual dates as ISO strings
        workout_date_strings = [date.isoformat() for date in sorted(workout_dates)]

        return {
            "workoutDates": workout_date_strings,
            "totalWorkouts": total_workouts,
            "workouts": [{"id": w["id"], "date": w["created_at"]} for w in workouts],
        }

    def _map_muscle_to_group(self, muscle: str) -> str:
        """Map muscle to group using static mapping with underscore/space normalization"""
        if not muscle:
            return "Other"
        m_lower = muscle.lower().strip()
        if m_lower in self.MUSCLE_MAPPING:
            return self.MUSCLE_MAPPING[m_lower]
        m_normalized = m_lower.replace("_", " ")
        if m_normalized in self.MUSCLE_MAPPING:
            return self.MUSCLE_MAPPING[m_normalized]
        m_underscored = m_lower.replace(" ", "_")
        return self.MUSCLE_MAPPING.get(m_underscored, "Other")

    def _calculate_current_streak(self, workout_dates: set) -> int:
        """Calculate current workout streak"""
        if not workout_dates:
            return 0

        # Use timezone-aware today
        today = datetime.now(timezone.utc).date()
        streak = 0

        # Count consecutive days backwards from today
        check_date = today
        while check_date in workout_dates:
            streak += 1
            check_date -= timedelta(days=1)

        return streak
