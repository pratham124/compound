import type { Exercise } from '@compound/contracts';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Blob } from '../components/Blob.tsx';
import { Chip } from '../components/Chip.tsx';
import { DashedAddTile } from '../components/DashedAddTile.tsx';
import { groupRow } from '../components/groupRow.ts';
import { PressableScale } from '../components/PressableScale.tsx';
import { chatButton, layout, radius, space, type, type Palette } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { displayLabel, muscleGroups, type MuscleGroup } from './catalogue.ts';
import { useCatalogue, useCustomExercises } from './CustomExercisesProvider.tsx';

export const DUMBBELL_ICON = 'M6 5v14 M3 8v8 M18 5v14 M21 8v8 M6 12h12';

type SelectExercise = (id: Exercise['id']) => void;

const exerciseKey = (exercise: Exercise) => exercise.id;

export const ExerciseRow = memo(function ExerciseRow({
  id,
  name,
  equipment,
  palette,
  onSelect,
  first = true,
  last = true,
  inWorkout = false,
  inDay = false,
}: {
  id: Exercise['id'];
  name: string;
  equipment: string | null;
  palette: Palette;
  onSelect: SelectExercise;
  first?: boolean;
  last?: boolean;
  inWorkout?: boolean;
  inDay?: boolean;
}) {
  const select = useCallback(() => onSelect(id), [id, onSelect]);
  const detail = displayLabel(equipment);
  const subtitle = inDay ? `${detail} · In day` : inWorkout ? `${detail} · In workout` : detail;

  const label = inDay
    ? `${name}, ${detail}, in day`
    : inWorkout
      ? `${name}, ${detail}, in workout`
      : `${name}, ${detail}`;

  return (
    <View
      style={[
        styles.group,
        first ? styles.groupFirst : null,
        last ? styles.groupLast : null,
        { backgroundColor: palette.card },
      ]}
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={inWorkout && !inDay ? 'Goes to it in your workout.' : undefined}
        accessibilityState={inDay ? { disabled: true } : undefined}
        disabled={inDay}
        haptic="none"
        onPress={select}
        style={[groupRow, styles.row]}
      >
        <Blob
          tint={palette.accentSoft}
          stroke={inDay ? palette.secondary : palette.accent}
          iconPath={DUMBBELL_ICON}
        />
        <View style={styles.rowText}>
          <Text style={[type.headline, { color: inDay ? palette.secondary : palette.label }]}>
            {name}
          </Text>
          <Text style={[type.subheadline, { color: palette.secondary }]}>{subtitle}</Text>
        </View>
        {inDay || inWorkout ? (
          <Svg width={22} height={22} viewBox="0 0 24 24" accessible={false}>
            <Path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke={inDay ? palette.secondary : palette.accent}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        ) : (
          <Text accessible={false} style={[type.title2, { color: palette.secondary }]}>
            {'›'}
          </Text>
        )}
      </PressableScale>
    </View>
  );
});

export function ExerciseList({
  onSelect,
  onNew,
  compact = false,
  inWorkout,
  inDay,
}: {
  onSelect: SelectExercise;
  /** Opens the form for an exercise the list doesn't have, with what was searched for as its name. */
  onNew: (name: string) => void;
  compact?: boolean;
  inWorkout?: ReadonlySet<Exercise['id']> | undefined;
  inDay?: ReadonlySet<Exercise['id']> | undefined;
}) {
  const { palette } = useAppearance();
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup>('All');
  const catalogue = useCatalogue();
  const { failed, reload } = useCustomExercises();
  const results = useMemo(() => catalogue.search({ query, muscle }), [catalogue, query, muscle]);

  function addNew() {
    // The form can open over this list, which would otherwise keep taking what is typed.
    Keyboard.dismiss();
    onNew(query.trim());
  }

  const renderExercise = useCallback(
    ({ item, index }: ListRenderItemInfo<Exercise>) => (
      <ExerciseRow
        id={item.id}
        name={item.name}
        equipment={item.equipment}
        palette={palette}
        onSelect={onSelect}
        first={index === 0}
        last={index === results.length - 1}
        inWorkout={inWorkout?.has(item.id) ?? false}
        inDay={inDay?.has(item.id) ?? false}
      />
    ),
    [onSelect, palette, results.length, inWorkout, inDay],
  );

  return (
    <FlatList
      style={{ backgroundColor: palette.bg }}
      contentContainerStyle={[styles.content, compact ? styles.contentCompact : null]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      data={results}
      renderItem={renderExercise}
      keyExtractor={exerciseKey}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      windowSize={7}
      ListHeaderComponent={
        <View style={styles.header}>
          {compact ? null : (
            <Text accessibilityRole="header" style={[type.largeTitle, { color: palette.label }]}>
              Exercises
            </Text>
          )}
          <TextInput
            accessibilityLabel="Search exercises"
            placeholder="Search exercises"
            placeholderTextColor={palette.secondary}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
            returnKeyType="search"
            style={[
              type.body,
              styles.search,
              { backgroundColor: palette.card, color: palette.label },
            ]}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filters}
          >
            {muscleGroups.map((group) => (
              <Chip
                key={group}
                label={group}
                selected={group === muscle}
                onPress={() => setMuscle(group)}
              />
            ))}
          </ScrollView>
          {failed ? (
            <DashedAddTile label="Could not open your own exercises. Retry" onPress={reload} />
          ) : (
            <DashedAddTile label="Add your own exercise" onPress={addNew} />
          )}
        </View>
      }
      ListEmptyComponent={
        <View style={styles.empty}>
          <Text style={[type.headline, { color: palette.label }]}>No matching exercises</Text>
          <Text style={[type.subheadline, { color: palette.secondary }]}>
            Try another name or muscle.
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.xxl,
    paddingBottom: chatButton.touch + space.xxl,
  },
  contentCompact: { paddingTop: space.xs },
  header: { gap: space.md, paddingBottom: space.md },
  search: {
    minHeight: layout.minTouch,
    borderRadius: radius.field,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  filters: { gap: space.sm },
  group: { paddingHorizontal: space.sm, paddingBottom: layout.groupGap },
  groupFirst: {
    paddingTop: space.sm,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  groupLast: {
    paddingBottom: space.sm,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowText: { flex: 1, gap: space.xxs },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxl },
});
