import { useState } from 'react';
import { StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { LayoutAnimationConfig } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useReduceMotion } from '../accessibility/useReduceMotion.ts';
import { Button } from '../components/Button.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { LinkRow, RowCard } from '../components/LinkRow.tsx';
import { chrome } from '../components/editorChrome.ts';
import { SheetBar } from '../components/SheetBar.tsx';
import { SheetBackButton, SheetButtonSpacer } from '../components/SheetCloseButton.tsx';
import { noticeMotion, slideLayout } from '../motion/layoutAnimations.ts';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { stepSlide } from './editorMotion.ts';
import { RoutineNameForm } from './NameStep.tsx';
import { currentRoutine, dayNumberName, MAX_DAYS, NAME_MAX, type Routine } from './routine.ts';
import type { DayDestination, RoutinesState } from './RoutinesProvider.tsx';

type SaveDaySheetProps = {
  routines: RoutinesState;
  /** False until the workout has loaded, when there is nothing to save yet. */
  ready: boolean;
  /** Where the day is being saved right now. */
  saving: DayDestination | null;
  /** Why nothing was saved, or null. */
  notice: string | null;
  onSave: (dayName: string, to: DayDestination) => void;
  /** The sheet is moving between choosing a routine and naming a new one. */
  onStepChange: () => void;
  onRetryRoutines: () => void;
  onClose: () => void;
};

/** Saves a finished workout as a day: pick the routine it goes at the end of, or name a new one. */
export function SaveDaySheet(props: SaveDaySheetProps) {
  const { palette } = useAppearance();
  const reduceMotion = useReduceMotion();
  const [step, setStep] = useState<'choose' | 'name'>('choose');
  const [dayName, setDayName] = useState('');
  const [routineName, setRoutineName] = useState('');

  function goTo(next: 'choose' | 'name') {
    if (props.saving === null) {
      props.onStepChange();
      setStep(next);
    }
  }

  return (
    <View style={[chrome.fill, { backgroundColor: palette.bg }]}>
      <LayoutAnimationConfig skipEntering>
        <Animated.View
          key={step}
          {...stepSlide(step === 'choose' ? 'left' : 'right', reduceMotion)}
          style={StyleSheet.absoluteFill}
        >
          {step === 'choose' ? (
            <ChooseStep
              {...props}
              dayName={dayName}
              onDayName={setDayName}
              onNewRoutine={() => goTo('name')}
            />
          ) : (
            <RoutineNameForm
              name={routineName}
              submit={{ label: 'Save routine', icon: 'check', busy: props.saving !== null }}
              topBar={
                <>
                  <SheetBackButton label="Back to the routines" onPress={() => goTo('choose')} />
                  <SheetButtonSpacer />
                </>
              }
              notice={<Notice text={props.notice} />}
              onName={setRoutineName}
              onSubmit={() => props.onSave(dayName, { kind: 'new', name: routineName })}
            />
          )}
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}

function Notice({ text, style }: { text: string | null; style?: StyleProp<TextStyle> }) {
  const { palette } = useAppearance();

  if (text === null) {
    return null;
  }

  return (
    <Animated.Text
      {...noticeMotion()}
      accessibilityRole="alert"
      style={[type.subheadline, style, { color: palette.danger }]}
    >
      {text}
    </Animated.Text>
  );
}

type ChooseStepProps = Omit<SaveDaySheetProps, 'onStepChange'> & {
  dayName: string;
  onDayName: (name: string) => void;
  onNewRoutine: () => void;
};

function ChooseStep({
  routines,
  ready,
  saving,
  notice,
  dayName,
  onDayName,
  onSave,
  onNewRoutine,
  onRetryRoutines,
  onClose,
}: ChooseStepProps) {
  const { palette } = useAppearance();
  const [naming, setNaming] = useState(false);
  const heading = [type.subheadline, styles.heading, { color: palette.secondary }];

  // Marked only to tell routines apart, so not when there is just one.
  const activeId =
    routines.kind === 'ready' && routines.routines.length > 1
      ? currentRoutine(routines.routines)?.id
      : undefined;

  return (
    <SafeAreaView style={chrome.fill}>
      <SheetBar title="Save as a day" onClose={onClose} />
      <Notice text={notice} style={styles.notice} />
      <Animated.ScrollView
        layout={slideLayout}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.section}>
          <Text style={heading}>Day name</Text>
          <TextInput
            accessibilityLabel="Day name"
            value={dayName}
            placeholder="Optional"
            placeholderTextColor={palette.secondary}
            maxLength={NAME_MAX}
            returnKeyType="done"
            onFocus={() => setNaming(true)}
            onBlur={() => setNaming(false)}
            onChangeText={onDayName}
            style={[
              type.title2,
              styles.dayName,
              {
                color: palette.label,
                borderBottomColor: naming ? palette.accent : palette.separatorStrong,
              },
            ]}
          />
        </View>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={heading}>
            Add to
          </Text>
          {routines.kind === 'failed' ? (
            <Button
              palette={palette}
              label="Could not open routines. Retry"
              variant="quiet"
              onPress={onRetryRoutines}
            />
          ) : null}
          {routines.kind === 'ready' && routines.routines.length > 0 ? (
            <RowCard>
              {routines.routines.map((routine) => {
                const summary = additionText(routine, dayName, routine.id === activeId);

                return (
                  <LinkRow
                    key={routine.id}
                    title={routine.name}
                    summary={summary}
                    accessibilityLabel={`${routine.name}, ${summary}`}
                    disabled={!ready || saving !== null || routine.days.length >= MAX_DAYS}
                    busy={saving?.kind === 'routine' && saving.id === routine.id}
                    onPress={() => onSave(dayName, { kind: 'routine', id: routine.id })}
                  />
                );
              })}
            </RowCard>
          ) : null}
          <DashedAddTile
            label="New routine"
            disabled={!ready || saving !== null || routines.kind !== 'ready'}
            onPress={onNewRoutine}
          />
        </View>
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

/** What tapping a routine will do: "Adds Day 4", "Adds Legs as day 4", or "Active, adds Day 4" on the active one. */
function additionText(routine: Routine, dayName: string, active: boolean): string {
  const count = routine.days.length;

  if (count >= MAX_DAYS) {
    return `${active ? 'Active, full' : 'Full'} at ${MAX_DAYS} days`;
  }

  const name = dayName.trim();
  const day = name === '' ? dayNumberName(count) : `${name} as day ${count + 1}`;

  return `${active ? 'Active, adds' : 'Adds'} ${day}`;
}

const styles = StyleSheet.create({
  // Outside the scroll view, so a failed save shows even with a long list scrolled down.
  notice: { paddingHorizontal: layout.screenMargin, paddingBottom: space.md },
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingBottom: space.xxl,
    gap: space.xl,
  },
  section: { gap: space.sm },
  heading: { paddingHorizontal: space.xs, fontWeight: '600' },
  dayName: {
    minHeight: layout.minTouch,
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
    borderBottomWidth: 2,
  },
});
