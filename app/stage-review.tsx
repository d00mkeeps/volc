// app/stage-review.tsx
import React, { useState, useEffect, useRef } from "react";
import {
  View,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
  StyleSheet,
  useColorScheme,
  Modal,
  TouchableWithoutFeedback,
} from "react-native";
import { YStack, XStack, Stack, useTheme, TextArea } from "tamagui";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import { v4 as uuidv4 } from "uuid";
import Toast from "react-native-toast-message";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import MaskedView from "@react-native-masked-view/masked-view";

import Text from "@/components/atoms/core/Text";
import Button from "@/components/atoms/core/Button";
import { AppIcon } from "@/assets/icons/IconMap";
import { stagingService } from "@/services/api/stagingService";
import { useWorkoutStore } from "@/stores/workout/WorkoutStore";
import { useUserStore } from "@/stores/userProfileStore";
import { useExerciseStore } from "@/stores/workout/exerciseStore";
import { toMetricWeight, roundWeight } from "@/utils/conversions";
import { CompleteWorkout } from "@/types/workout";
import { ParsedExerciseData, ParsedSetData, StagedWorkout } from "@/types/staging";

const formatDurationSeconds = (seconds: number | string | null | undefined): string => {
  if (seconds === null || seconds === undefined || seconds === "") return "";
  const num = typeof seconds === "number" ? seconds : Number(seconds);
  if (isNaN(num)) return String(seconds);
  const hours = Math.floor(num / 3600);
  const minutes = Math.floor((num % 3600) / 60);
  const remainingSeconds = num % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
};

const parseDurationToSeconds = (text: string): number | null => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":").map((p) => parseInt(p, 10) || 0);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
  }
  const numeric = Number(trimmed);
  return isNaN(numeric) ? null : numeric;
};

export default function StageReviewScreen() {
  const router = useRouter();
  const { stagedId } = useLocalSearchParams<{ stagedId?: string }>();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";

  const { userProfile } = useUserStore();
  const { exercises: exerciseCatalog } = useExerciseStore();
  const isImperial = userProfile?.is_imperial ?? false;

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [stagedRecord, setStagedRecord] = useState<StagedWorkout | null>(null);

  // Editable workout fields
  const [workoutName, setWorkoutName] = useState("Workout");
  const [workoutDate, setWorkoutDate] = useState<Date>(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [workoutNotes, setWorkoutNotes] = useState("");
  const [exercises, setExercises] = useState<ParsedExerciseData[]>([]);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [exerciseUnits, setExerciseUnits] = useState<Record<number, "kg" | "lbs">>({});
  const [globalUnit, setGlobalUnit] = useState<"kg" | "lbs">(isImperial ? "lbs" : "kg");

  const titleInputRef = useRef<TextInput>(null);

  const getUnitForExercise = (idx: number): "kg" | "lbs" => {
    return exerciseUnits[idx] || globalUnit;
  };

  const toggleUnitForExercise = (idx: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExerciseUnits((prev) => {
      const current = prev[idx] || globalUnit;
      return { ...prev, [idx]: current === "kg" ? "lbs" : "kg" };
    });
  };

  useEffect(() => {
    async function loadStaged() {
      if (!stagedId) {
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        const record = await stagingService.getStagedWorkout(stagedId);
        setStagedRecord(record);

        if (record?.parsed_workout) {
          const pw = record.parsed_workout;
          setWorkoutName(pw.name || "Workout");
          setWorkoutNotes(pw.notes || "");
          if (pw.detected_unit === "lbs" || pw.detected_unit === "kg") {
            setGlobalUnit(pw.detected_unit);
          }

          if (pw.workout_timestamp) {
            try {
              const parsedDate = new Date(pw.workout_timestamp);
              setWorkoutDate(parsedDate > new Date() ? new Date() : parsedDate);
            } catch (e) {
              setWorkoutDate(new Date());
            }
          }

          setExercises(pw.exercises || []);
        }
      } catch (err: any) {
        console.error("[StageReview] Failed to load staged record:", err);
        Toast.show({
          type: "error",
          text1: "Error Loading Staged Workout",
          text2: err?.message || "Could not retrieve parsed workout data.",
        });
      } finally {
        setIsLoading(false);
      }
    }

    loadStaged();
  }, [stagedId]);

  // Exercise manipulation handlers
  const handleUpdateExerciseName = (index: number, newName: string) => {
    setExercises((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], exercise_name: newName };
      return updated;
    });
  };

  const handleUpdateExerciseNotes = (index: number, newNotes: string) => {
    setExercises((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], notes: newNotes };
      return updated;
    });
  };

  const handleRemoveExercise = (index: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setExercises((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddExercise = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExercises((prev) => [
      ...prev,
      {
        exercise_name: "New Exercise",
        definition_id: null,
        matched_canonical_name: null,
        order_index: prev.length,
        notes: null,
        sets: [
          {
            set_number: 1,
            weight: null,
            reps: 10,
            rpe: null,
            duration: null,
            distance: null,
          },
        ],
      },
    ]);
  };

  // Set manipulation handlers
  const handleUpdateSet = (
    exIdx: number,
    setIdx: number,
    field: keyof ParsedSetData,
    value: any
  ) => {
    setExercises((prev) => {
      const updated = [...prev];
      const targetEx = { ...updated[exIdx] };
      const updatedSets = [...targetEx.sets];
      let formattedVal = value === "" ? null : isNaN(Number(value)) ? value : Number(value);
      if (field === "duration" && typeof value === "string") {
        formattedVal = parseDurationToSeconds(value);
      }
      updatedSets[setIdx] = {
        ...updatedSets[setIdx],
        [field]: formattedVal,
      };
      targetEx.sets = updatedSets;
      updated[exIdx] = targetEx;
      return updated;
    });
  };

  const handleAddSet = (exIdx: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExercises((prev) => {
      const updated = [...prev];
      const targetEx = { ...updated[exIdx] };
      const lastSet = targetEx.sets[targetEx.sets.length - 1];

      const newSet: ParsedSetData = {
        set_number: targetEx.sets.length + 1,
        weight: lastSet ? lastSet.weight : null,
        reps: lastSet ? lastSet.reps : null,
        rpe: lastSet ? lastSet.rpe : null,
        duration: lastSet ? lastSet.duration : null,
        distance: lastSet ? lastSet.distance : null,
      };

      targetEx.sets = [...targetEx.sets, newSet];
      updated[exIdx] = targetEx;
      return updated;
    });
  };

  const handleRemoveSet = (exIdx: number, setIdx: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExercises((prev) => {
      const updated = [...prev];
      const targetEx = { ...updated[exIdx] };
      if (targetEx.sets.length <= 1) {
        return prev;
      }
      const filtered = targetEx.sets
        .filter((_, idx) => idx !== setIdx)
        .map((s, idx) => ({ ...s, set_number: idx + 1 }));
      targetEx.sets = filtered;
      updated[exIdx] = targetEx;
      return updated;
    });
  };

  // Save handler: commits to production workouts
  const handleConfirmSave = async () => {
    if (exercises.length === 0) {
      Alert.alert("Empty Workout", "Please add at least one exercise before saving.");
      return;
    }

    if (workoutDate > new Date()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Toast.show({
        type: "error",
        text1: "Invalid Workout Date",
        text2: "You cannot log a workout in the future.",
      });
      return;
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setIsSaving(true);
      const workoutId = uuidv4();
      const userId =
        userProfile?.auth_user_uuid || userProfile?.user_id?.toString() || "";
      const createdIso = workoutDate.toISOString();
      const nowIso = new Date().toISOString();

      const completeWorkout: CompleteWorkout = {
        id: workoutId,
        user_id: userId,
        name: workoutName.trim() || "Workout",
        notes: workoutNotes.trim(),
        created_at: createdIso,
        updated_at: nowIso,
        is_template: false,
        workout_exercises: exercises.map((ex, exIdx) => {
          const exerciseId = uuidv4();
          const exIsImperial = getUnitForExercise(exIdx) === "lbs";
          return {
            id: exerciseId,
            definition_id: ex.definition_id || undefined,
            workout_id: workoutId,
            name: ex.exercise_name,
            order_index: exIdx,
            notes: ex.notes || undefined,
            created_at: createdIso,
            updated_at: nowIso,
            workout_exercise_sets: ex.sets.map((s, setIdx) => {
              let metricWeight: number | null = null;
              if (s.weight != null && !isNaN(Number(s.weight))) {
                metricWeight = roundWeight(
                  toMetricWeight(Number(s.weight), exIsImperial)
                );
              }

              return {
                id: uuidv4(),
                exercise_id: exerciseId,
                set_number: setIdx + 1,
                weight: metricWeight,
                reps: s.reps != null ? Number(s.reps) : null,
                rpe: s.rpe != null ? Number(s.rpe) : null,
                duration: s.duration != null ? String(s.duration) : null,
                distance: s.distance != null ? Number(s.distance) : null,
                is_completed: true,
                created_at: createdIso,
                updated_at: nowIso,
              };
            }),
          };
        }),
      };

      // 1. Commit to production workout store
      await useWorkoutStore.getState().createWorkout(completeWorkout);

      // 2. Mark staging record confirmed if stagedId exists
      if (stagedId) {
        stagingService
          .updateStagedWorkout(stagedId, {
            status: "confirmed",
            parsed_workout: {
              name: workoutName,
              workout_timestamp: createdIso,
              notes: workoutNotes,
              exercises,
            },
          })
          .catch((e) => console.warn("[StageReview] Staging status update warning:", e));
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Toast.show({
        type: "success",
        text1: "Workout Saved! 🎉",
        text2: `${completeWorkout.name} logged successfully.`,
      });

      router.replace("/(tabs)");
    } catch (err: any) {
      console.error("[StageReview] Failed to confirm workout:", err);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Toast.show({
        type: "error",
        text1: "Save Failed",
        text2: err?.message || "Could not save workout to production.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Discard handler
  const handleDiscard = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      "Discard Workout",
      "Are you sure you want to discard this staged workout?",
      [
        { text: "Keep Reviewing", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: async () => {
            if (stagedId) {
              stagingService
                .updateStagedWorkout(stagedId, { status: "discarded" })
                .catch(() => {});
            }
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace("/(tabs)");
            }
          },
        },
      ]
    );
  };

  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.background.val,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <ActivityIndicator size="large" color="#f84f3e" />
        <Text size="medium" color="$textMuted" marginTop="$3">
          Loading staged workout...
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Top Glassmorphic Navigation Bar with Blur Gradient & Compact Height */}
      <View
        pointerEvents="box-none"
        style={[
          styles.navBar,
          {
            paddingTop: Math.max(8, insets.top * 0.75),
            paddingBottom: 6,
          },
        ]}
      >
        {/* Blur Gradient Background */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <MaskedView
            style={{ flex: 1 }}
            maskElement={
              <LinearGradient
                colors={["black", "transparent"]}
                locations={[0.7, 1]}
                style={{ flex: 1 }}
              />
            }
          >
            <BlurView
              intensity={65}
              tint={isDark ? "dark" : "light"}
              style={{ flex: 1 }}
            />
          </MaskedView>
        </View>
        <LinearGradient
          colors={
            isDark
              ? ["rgba(35, 31, 32, 0.95)", "rgba(35, 31, 32, 0)"]
              : ["rgba(255, 255, 255, 0.95)", "rgba(255, 255, 255, 0)"]
          }
          locations={[0.6, 1]}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />

        <XStack
          justifyContent="space-between"
          alignItems="center"
          paddingHorizontal="$4"
          paddingVertical="$1"
          pointerEvents="box-none"
        >
          {/* Back / Discard Button */}
          <TouchableOpacity
            onPress={handleDiscard}
            activeOpacity={0.7}
            style={styles.circleButton}
          >
            <AppIcon name="X" size={18} color="$textMuted" />
          </TouchableOpacity>

          {/* Title with Subtitle Badge (Enlarged) */}
          <YStack alignItems="center">
            <Text size="large" fontWeight="800" color="$text">
              Review Workout
            </Text>
            <Text size="small" color="$accentColor" fontWeight="700">
              {exercises.length} {exercises.length === 1 ? "Exercise" : "Exercises"} Extracted
            </Text>
          </YStack>

          {/* Spacer to keep title centered now that top-right discard button is removed */}
          <View style={{ width: 34, height: 34 }} />
        </XStack>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 46,
            paddingBottom: insets.bottom + 110,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Main Workout Info Card (Supports Flipping to Raw Notes) */}
        <YStack
          backgroundColor="$backgroundSoft"
          borderRadius="$4"
          padding="$4"
          borderWidth={1}
          borderColor={isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)"}
          marginBottom="$3.5"
          gap="$3"
          position="relative"
          overflow="hidden"
        >
          {/* Volc Orange accent marker */}
          <View style={styles.accentLine} />

          {isCardFlipped ? (
            /* Flipped Side: Original Raw Notes with exact same TextArea styling as Scratchpad */
            <YStack gap="$2">
              <XStack justifyContent="space-between" alignItems="center">
                <XStack alignItems="center">
                  <View style={{ width: 16, height: 16, justifyContent: "center", alignItems: "center", marginRight: 8 }}>
                    <AppIcon name="FileText" size={14} color="$accentColor" />
                  </View>
                  <Text size="xs" color="$accentColor" fontWeight="700" letterSpacing={0.5}>
                    ORIGINAL NOTES
                  </Text>
                </XStack>
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setIsCardFlipped(false);
                  }}
                  activeOpacity={0.7}
                  style={styles.cardFlipBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <AppIcon name="GripVertical" size={16} color="$accentColor" />
                </TouchableOpacity>
              </XStack>

              <TextArea
                value={stagedRecord?.raw_text || workoutNotes || ""}
                onChangeText={(val) => {
                  if (stagedRecord) {
                    setStagedRecord({ ...stagedRecord, raw_text: val });
                  }
                }}
                placeholder="No raw notes available..."
                placeholderTextColor="$textMuted"
                backgroundColor="transparent"
                borderWidth={0}
                borderColor="transparent"
                focusStyle={{
                  borderWidth: 0,
                  borderColor: "transparent",
                }}
                color="$text"
                minHeight={150}
                textAlignVertical="top"
                multiline
                style={{
                  fontSize: 16,
                  lineHeight: 24,
                  borderWidth: 0,
                  outlineWidth: 0,
                  padding: 0,
                }}
              />
            </YStack>
          ) : (
            /* Front Side: Workout Name, Notes, Date/Time & Default Unit */
            <>
              {/* Header Row: TITLE (clickable with pencil icon right next to it) + Flip 3-line icon in top-right */}
              <XStack justifyContent="space-between" alignItems="center">
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => titleInputRef.current?.focus()}
                >
                  <XStack alignItems="center">
                    <Text size="xs" color="$textMuted" fontWeight="700" letterSpacing={0.5} marginRight={6}>
                      TITLE
                    </Text>
                    <View style={{ width: 16, height: 16, justifyContent: "center", alignItems: "center" }}>
                      <AppIcon name="Edit" size={13} color="$textMuted" />
                    </View>
                  </XStack>
                </TouchableOpacity>

                {/* 3-line icon in top-right to flip the card */}
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setIsCardFlipped(true);
                  }}
                  activeOpacity={0.7}
                  style={styles.cardFlipBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <AppIcon name="GripVertical" size={16} color="$textMuted" />
                </TouchableOpacity>
              </XStack>

              {/* Workout Title Input */}
              <TextInput
                ref={titleInputRef}
                value={workoutName}
                onChangeText={setWorkoutName}
                placeholder="e.g. Chest & Triceps Workout"
                placeholderTextColor="#777777"
                style={[
                  styles.titleInput,
                  { color: theme.color.val },
                ]}
              />

              {/* Session Notes at top near workout name */}
              <YStack gap="$1">
                <Text size="xs" color="$textMuted" fontWeight="700" letterSpacing={0.5}>
                  NOTES
                </Text>
                <TextInput
                  value={workoutNotes}
                  onChangeText={setWorkoutNotes}
                  placeholder="Add workout notes..."
                  placeholderTextColor="#777777"
                  multiline
                  numberOfLines={2}
                  style={[
                    styles.notesInput,
                    {
                      color: theme.color.val,
                      backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)",
                    },
                  ]}
                />
              </YStack>

              {/* Date, Time & Units Row */}
              <XStack justifyContent="space-between" alignItems="center" paddingTop="$1">
                {/* Date & Time pill with fixed gap to prevent clock icon overlapping text */}
                <TouchableOpacity
                  onPress={() => setShowDatePicker(true)}
                  style={styles.dateTimePill}
                  activeOpacity={0.7}
                >
                  <XStack alignItems="center">
                    <View style={{ width: 16, height: 16, justifyContent: "center", alignItems: "center", marginRight: 8 }}>
                      <AppIcon name="Clock" size={14} color="$accentColor" />
                    </View>
                    <Text size="small" color="$text" fontWeight="600">
                      {workoutDate.toLocaleDateString(undefined, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </Text>
                    <View style={{ width: 14, height: 14, justifyContent: "center", alignItems: "center", marginLeft: 6 }}>
                      <AppIcon name="ChevronDown" size={12} color="$textMuted" />
                    </View>
                  </XStack>
                </TouchableOpacity>

                {/* Default Workout Unit Selector */}
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setGlobalUnit((u) => (u === "kg" ? "lbs" : "kg"));
                  }}
                  activeOpacity={0.7}
                  style={styles.unitPill}
                >
                  <Text size="xs" color="$accentColor" fontWeight="700">
                    {globalUnit.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              </XStack>
            </>
          )}
        </YStack>

        {/* Date & Time Picker Modal for iOS / Inline for Android */}
        {Platform.OS === "ios" ? (
          <Modal
            visible={showDatePicker}
            transparent={true}
            animationType="fade"
            onRequestClose={() => setShowDatePicker(false)}
          >
            <TouchableWithoutFeedback onPress={() => setShowDatePicker(false)}>
              <View style={styles.datePickerBackdrop}>
                <TouchableWithoutFeedback>
                  <View
                    style={[
                      styles.datePickerCard,
                      {
                        backgroundColor: isDark ? "#2a2627" : "#f5f5f5",
                        borderColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)",
                      },
                    ]}
                  >
                    <XStack justifyContent="space-between" alignItems="center" paddingBottom="$3">
                      <Text size="medium" fontWeight="700" color="$text">
                        Workout Date & Time
                      </Text>
                      <TouchableOpacity
                        onPress={() => setShowDatePicker(false)}
                        style={styles.datePickerDoneBtn}
                      >
                        <Text size="small" fontWeight="700" color="#f84f3e">
                          Done
                        </Text>
                      </TouchableOpacity>
                    </XStack>

                    <DateTimePicker
                      value={workoutDate}
                      mode="datetime"
                      display="spinner"
                      maximumDate={new Date()}
                      themeVariant={isDark ? "dark" : "light"}
                      textColor={theme.color.val}
                      onChange={(_, selectedDate) => {
                        if (selectedDate) {
                          setWorkoutDate(selectedDate > new Date() ? new Date() : selectedDate);
                        }
                      }}
                    />
                  </View>
                </TouchableWithoutFeedback>
              </View>
            </TouchableWithoutFeedback>
          </Modal>
        ) : (
          showDatePicker && (
            <DateTimePicker
              value={workoutDate}
              mode="datetime"
              display="default"
              maximumDate={new Date()}
              onChange={(_, selectedDate) => {
                setShowDatePicker(false);
                if (selectedDate) {
                  setWorkoutDate(selectedDate > new Date() ? new Date() : selectedDate);
                }
              }}
            />
          )
        )}

        {/* Exercises Section Header */}
        <XStack justifyContent="space-between" alignItems="center" marginBottom="$2.5" marginTop="$1">
          <Text size="medium" fontWeight="700" color="$text">
            Exercises
          </Text>
          <TouchableOpacity
            onPress={handleAddExercise}
            style={styles.addExerciseHeaderBtn}
            activeOpacity={0.7}
          >
            <AppIcon name="Plus" size={14} color="#f84f3e" />
            <Text size="xs" fontWeight="700" color="#f84f3e" marginLeft={6}>
              Add Exercise
            </Text>
          </TouchableOpacity>
        </XStack>

        {/* Exercise Cards */}
        {exercises.map((exercise, exIdx) => {
          const isMatched = Boolean(exercise.definition_id);
          const currentExUnit = getUnitForExercise(exIdx);

          return (
            <YStack
              key={exIdx}
              backgroundColor="$backgroundSoft"
              borderRadius="$4"
              padding="$3.5"
              borderWidth={1}
              borderColor={isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)"}
              marginBottom="$3"
              gap="$2.5"
            >
              {/* Exercise Header */}
              <XStack justifyContent="space-between" alignItems="flex-start">
                <YStack flex={1} marginRight="$2">
                  <TextInput
                    value={exercise.exercise_name}
                    onChangeText={(text) => handleUpdateExerciseName(exIdx, text)}
                    placeholder="Exercise Name"
                    placeholderTextColor="#777777"
                    style={[
                      styles.exerciseTitleInput,
                      { color: theme.color.val },
                    ]}
                  />

                  {/* Canonical Match Pill */}
                  <XStack alignItems="center" gap="$1" marginTop="$1.5">
                    <View
                      style={[
                        styles.badgePill,
                        {
                          backgroundColor: isMatched
                            ? "rgba(52, 199, 89, 0.15)"
                            : "rgba(255, 149, 0, 0.15)",
                        },
                      ]}
                    >
                      <View style={{ width: 14, height: 14, justifyContent: "center", alignItems: "center", marginRight: 5 }}>
                        <AppIcon
                          name={isMatched ? "Check" : "AlertCircle"}
                          size={11}
                          color={isMatched ? "#34C759" : "#FF9500"}
                        />
                      </View>
                      <Text
                        size="xs"
                        fontWeight="600"
                        color={isMatched ? "#34C759" : "#FF9500"}
                        numberOfLines={1}
                      >
                        {isMatched
                          ? `Matched: ${exercise.matched_canonical_name || exercise.exercise_name}`
                          : "Custom Exercise"}
                      </Text>
                    </View>
                  </XStack>
                </YStack>

                {/* Exercise Actions: Granular Unit Toggle & Delete */}
                <XStack alignItems="center" gap="$2">
                  <TouchableOpacity
                    onPress={() => toggleUnitForExercise(exIdx)}
                    activeOpacity={0.7}
                    style={[
                      styles.exerciseUnitPill,
                      {
                        backgroundColor:
                          currentExUnit === "lbs"
                            ? "rgba(248, 79, 62, 0.15)"
                            : "rgba(255, 255, 255, 0.08)",
                        borderColor:
                          currentExUnit === "lbs"
                            ? "rgba(248, 79, 62, 0.35)"
                            : "rgba(255, 255, 255, 0.12)",
                      },
                    ]}
                  >
                    <Text
                      size="xs"
                      fontWeight="700"
                      color={currentExUnit === "lbs" ? "$accentColor" : "$textMuted"}
                    >
                      {currentExUnit.toUpperCase()}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleRemoveExercise(exIdx)}
                    style={styles.deleteIconBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <AppIcon name="Trash2" size={16} color="$textMuted" />
                  </TouchableOpacity>
                </XStack>
              </XStack>

              {/* Exercise Notes Row (Always visible, editable, with generous icon spacing) */}
              <XStack
                alignItems="center"
                backgroundColor={isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)"}
                paddingHorizontal="$2.5"
                paddingVertical="$1.5"
                borderRadius="$2"
              >
                <View style={{ width: 14, height: 14, justifyContent: "center", alignItems: "center", marginRight: 8 }}>
                  <AppIcon name="FileText" size={13} color="$accentColor" />
                </View>
                <TextInput
                  value={exercise.notes || ""}
                  onChangeText={(text) => handleUpdateExerciseNotes(exIdx, text)}
                  placeholder="Notes (e.g. 1x / single arm, cues, dropset)..."
                  placeholderTextColor="#666666"
                  style={{
                    flex: 1,
                    fontSize: 12,
                    fontStyle: "italic",
                    color: theme.color.val,
                    padding: 0,
                  }}
                />
              </XStack>

              {/* Dynamic Exercise Capability Determination */}
              {(() => {
                const def = exerciseCatalog.find(
                  (d) =>
                    d.id === exercise.definition_id ||
                    (exercise.matched_canonical_name &&
                      d.standard_name.toLowerCase() ===
                        exercise.matched_canonical_name.toLowerCase())
                );
                const hasDistanceSets = exercise.sets.some((s) => s.distance != null);
                const hasDurationSets = exercise.sets.some((s) => s.duration != null);
                const isCardio = def
                  ? (def.uses_distance || def.movement_pattern === "cardio" || !def.uses_weight)
                  : (hasDistanceSets || /run|jog|walk|cycle|bike|swim|row|cardio/i.test(exercise.exercise_name));

                const showDistance = def ? def.uses_distance : (isCardio || hasDistanceSets);
                const showDuration = def ? def.uses_duration : (isCardio || hasDurationSets);
                const showWeight = def ? def.uses_weight : (!isCardio || exercise.sets.some((s) => s.weight != null));
                const showReps = def ? def.uses_reps : (!isCardio || exercise.sets.some((s) => s.reps != null));
                const distanceUnitLabel = isImperial ? "MI" : "KM";

                return (
                  <>
                    {/* Table Column Headers with Dynamic Capabilities */}
                    <XStack
                      paddingHorizontal="$2"
                      paddingVertical="$1"
                      marginTop="$1"
                      borderBottomWidth={1}
                      borderBottomColor={isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)"}
                    >
                      <Text size="xs" color="$textMuted" fontWeight="700" width={36} textAlign="center">
                        SET
                      </Text>
                      {showDistance && (
                        <Text
                          size="xs"
                          color="$textMuted"
                          fontWeight="700"
                          flex={1}
                          textAlign="center"
                        >
                          DISTANCE ({distanceUnitLabel})
                        </Text>
                      )}
                      {showDuration && (
                        <Text
                          size="xs"
                          color="$textMuted"
                          fontWeight="700"
                          flex={1}
                          textAlign="center"
                        >
                          TIME
                        </Text>
                      )}
                      {showWeight && (
                        <Text
                          size="xs"
                          color="$textMuted"
                          fontWeight="700"
                          flex={1}
                          textAlign="center"
                        >
                          WEIGHT ({currentExUnit.toUpperCase()})
                        </Text>
                      )}
                      {showReps && (
                        <Text
                          size="xs"
                          color="$textMuted"
                          fontWeight="700"
                          flex={1}
                          textAlign="center"
                        >
                          REPS
                        </Text>
                      )}
                      <Text
                        size="xs"
                        color="$textMuted"
                        fontWeight="700"
                        width={46}
                        textAlign="center"
                      >
                        RPE
                      </Text>
                      <Stack width={26} />
                    </XStack>

                    {/* Set Rows */}
                    {exercise.sets.map((set, setIdx) => (
                      <XStack
                        key={setIdx}
                        alignItems="center"
                        paddingVertical="$1.5"
                        gap="$2"
                      >
                        {/* Set Number Pill */}
                        <View style={styles.setNumberBadge}>
                          <Text size="small" fontWeight="700" color="$textMuted">
                            {setIdx + 1}
                          </Text>
                        </View>

                        {/* Distance Input Capsule */}
                        {showDistance && (
                          <TextInput
                            value={set.distance != null ? String(set.distance) : ""}
                            onChangeText={(val) => handleUpdateSet(exIdx, setIdx, "distance", val)}
                            placeholder="0.0"
                            placeholderTextColor="#555"
                            keyboardType="decimal-pad"
                            style={[
                              styles.inputCapsule,
                              {
                                flex: 1,
                                color: theme.color.val,
                                backgroundColor: isDark
                                  ? "rgba(255,255,255,0.06)"
                                  : "rgba(0,0,0,0.04)",
                              },
                            ]}
                          />
                        )}

                        {/* Duration Input Capsule */}
                        {showDuration && (
                          <TextInput
                            value={formatDurationSeconds(set.duration)}
                            onChangeText={(val) => handleUpdateSet(exIdx, setIdx, "duration", val)}
                            placeholder="mm:ss"
                            placeholderTextColor="#555"
                            keyboardType="numbers-and-punctuation"
                            style={[
                              styles.inputCapsule,
                              {
                                flex: 1,
                                color: theme.color.val,
                                backgroundColor: isDark
                                  ? "rgba(255,255,255,0.06)"
                                  : "rgba(0,0,0,0.04)",
                              },
                            ]}
                          />
                        )}

                        {/* Weight Input Capsule */}
                        {showWeight && (
                          <TextInput
                            value={set.weight != null ? String(set.weight) : ""}
                            onChangeText={(val) => handleUpdateSet(exIdx, setIdx, "weight", val)}
                            placeholder="—"
                            placeholderTextColor="#555"
                            keyboardType="numeric"
                            style={[
                              styles.inputCapsule,
                              {
                                flex: 1,
                                color: theme.color.val,
                                backgroundColor: isDark
                                  ? "rgba(255,255,255,0.06)"
                                  : "rgba(0,0,0,0.04)",
                              },
                            ]}
                          />
                        )}

                        {/* Reps Input Capsule */}
                        {showReps && (
                          <TextInput
                            value={set.reps != null ? String(set.reps) : ""}
                            onChangeText={(val) => handleUpdateSet(exIdx, setIdx, "reps", val)}
                            placeholder="—"
                            placeholderTextColor="#555"
                            keyboardType="numeric"
                            style={[
                              styles.inputCapsule,
                              {
                                flex: 1,
                                color: theme.color.val,
                                backgroundColor: isDark
                                  ? "rgba(255,255,255,0.06)"
                                  : "rgba(0,0,0,0.04)",
                              },
                            ]}
                          />
                        )}

                        {/* RPE Input Capsule */}
                        <TextInput
                          value={set.rpe != null ? String(set.rpe) : ""}
                          onChangeText={(val) => handleUpdateSet(exIdx, setIdx, "rpe", val)}
                          placeholder="—"
                          placeholderTextColor="#555"
                          keyboardType="numeric"
                          style={[
                            styles.inputCapsule,
                            {
                              width: 46,
                              color: theme.color.val,
                              backgroundColor: isDark
                                ? "rgba(255,255,255,0.06)"
                                : "rgba(0,0,0,0.04)",
                            },
                          ]}
                        />

                        {/* Delete Set */}
                        <TouchableOpacity
                          onPress={() => handleRemoveSet(exIdx, setIdx)}
                          style={{ width: 26, alignItems: "center" }}
                          disabled={exercise.sets.length <= 1}
                        >
                          <AppIcon
                            name="X"
                            size={15}
                            color={exercise.sets.length <= 1 ? "transparent" : "$textMuted"}
                          />
                        </TouchableOpacity>
                      </XStack>
                    ))}
                  </>
                );
              })()}

              {/* Add Set Button */}
              <TouchableOpacity
                onPress={() => handleAddSet(exIdx)}
                style={styles.addSetRowBtn}
                activeOpacity={0.7}
              >
                <AppIcon name="Plus" size={13} color="#f84f3e" />
                <Text size="xs" fontWeight="700" color="#f84f3e" marginLeft={6}>
                  Add Set
                </Text>
              </TouchableOpacity>
            </YStack>
          );
        })}

        {/* Append Exercise Button */}
        <TouchableOpacity
          onPress={handleAddExercise}
          style={styles.addExerciseCardBtn}
          activeOpacity={0.7}
        >
          <XStack alignItems="center" justifyContent="center">
            <AppIcon name="PlusCircle" size={18} color="#f84f3e" />
            <Text size="small" fontWeight="700" color="#f84f3e" marginLeft={8}>
              Add Another Exercise
            </Text>
          </XStack>
        </TouchableOpacity>
      </ScrollView>

      {/* Floating Bottom Bar: Glassmorphic Volc Gradient Confirm Button */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(16, insets.bottom) }]}>
        <BlurView
          intensity={60}
          tint={isDark ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={
            isDark
              ? ["rgba(35, 31, 32, 0.4)", "rgba(35, 31, 32, 0.95)"]
              : ["rgba(255, 255, 255, 0.4)", "rgba(255, 255, 255, 0.95)"]
          }
          style={StyleSheet.absoluteFill}
        />

        <TouchableOpacity
          onPress={handleConfirmSave}
          disabled={isSaving}
          activeOpacity={0.85}
          style={[
            styles.confirmBtn,
            { opacity: isSaving || exercises.length === 0 ? 0.6 : 1 },
          ]}
        >
          <LinearGradient
            colors={["#f84f3e", "#f97316"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {isSaving ? (
            <XStack alignItems="center" justifyContent="center">
              <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 8 }} />
              <Text size="medium" fontWeight="700" color="#ffffff">
                Saving to Volc...
              </Text>
            </XStack>
          ) : (
            <XStack alignItems="center" justifyContent="center">
              <AppIcon name="Check" size={18} color="#ffffff" />
              <Text size="medium" fontWeight="700" color="#ffffff" marginLeft={8}>
                Confirm & Log Workout
              </Text>
            </XStack>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#231f20",
  },
  navBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.06)",
  },
  circleButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.08)",
    justifyContent: "center",
    alignItems: "center",
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  accentLine: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: "#f84f3e",
    borderTopLeftRadius: 16,
    borderBottomLeftRadius: 16,
  },
  titleInput: {
    fontSize: 20,
    fontWeight: "700",
    paddingVertical: 2,
  },
  cardFlipBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.06)",
    justifyContent: "center",
    alignItems: "center",
  },
  notesInput: {
    fontSize: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    minHeight: 44,
    textAlignVertical: "top",
  },
  dateTimePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  datePickerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  datePickerCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 10,
  },
  datePickerDoneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(248, 79, 62, 0.12)",
  },
  unitPill: {
    backgroundColor: "rgba(248, 79, 62, 0.12)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(248, 79, 62, 0.3)",
  },
  exerciseUnitPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  notesToggle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 4,
  },
  addExerciseHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  exerciseTitleInput: {
    fontSize: 17,
    fontWeight: "700",
    paddingVertical: 2,
  },
  badgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  deleteIconBtn: {
    padding: 6,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 8,
  },
  setNumberBadge: {
    width: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  inputCapsule: {
    height: 38,
    textAlign: "center",
    borderRadius: 10,
    fontSize: 15,
    fontWeight: "600",
  },
  addSetRowBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginTop: 2,
  },
  addExerciseCardBtn: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(248, 79, 62, 0.4)",
    backgroundColor: "rgba(248, 79, 62, 0.05)",
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  bottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.08)",
    zIndex: 20,
  },
  confirmBtn: {
    height: 50,
    borderRadius: 25,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
    shadowColor: "#f84f3e",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
});
