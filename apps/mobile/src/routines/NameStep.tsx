import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { ClayButton } from '../components/ClayButton.tsx';
import { GlassButton } from '../components/GlassIconButton.tsx';
import {
  SHEET_BUTTON_SIZE,
  SheetBackButton,
  SheetButtonSpacer,
  SheetCloseButton,
} from '../components/SheetCloseButton.tsx';
import { layout, space, type } from '../theme/tokens.ts';
import { useAppearance } from '../theme/useAppearance.ts';
import { chrome } from './editorChrome.ts';
import { NAME_MAX } from './routine.ts';
import type { EditorStep } from './RoutineEditor.tsx';

export function StepDots({ step }: { step: EditorStep }) {
  const { palette } = useAppearance();

  const dot = (on: boolean) => [
    styles.dot,
    on ? styles.dotOn : null,
    { backgroundColor: on ? palette.accent : palette.separatorStrong },
  ];

  return (
    <View
      accessible
      accessibilityLabel={`Step ${step === 'name' ? 1 : 2} of 2`}
      style={styles.dots}
    >
      <View style={dot(step === 'name')} />
      <View style={dot(step === 'days')} />
    </View>
  );
}

type NameStepProps = {
  mode: 'new' | 'edit';
  name: string;
  onName: (name: string) => void;
  onNext: () => void;
  onClose: () => void;
};

export function NameStep({ mode, name, onName, onNext, onClose }: NameStepProps) {
  if (mode === 'edit') {
    return (
      <RoutineNameForm
        name={name}
        submit={{ label: 'Done', icon: 'check' }}
        topBar={
          <>
            <SheetBackButton label="Back to the days" onPress={onNext} />
            <SheetButtonSpacer />
          </>
        }
        onName={onName}
        onSubmit={onNext}
      />
    );
  }

  return (
    <RoutineNameForm
      name={name}
      submit={{ label: 'Next', icon: 'arrow' }}
      topBar={
        <>
          <SheetButtonSpacer />
          <StepDots step="name" />
          <SheetCloseButton onPress={onClose} />
        </>
      }
      onName={onName}
      onSubmit={onNext}
    />
  );
}

type RoutineNameFormProps = {
  name: string;
  submit: { label: string; icon: 'arrow' | 'check'; busy?: boolean };
  topBar: ReactNode;
  /** Shown above the question, such as why the last save failed. */
  notice?: ReactNode;
  onName: (name: string) => void;
  onSubmit: () => void;
};

/** The full-screen step that names a routine: one big question, the field, and a round button that waits for a name. */
export function RoutineNameForm({
  name,
  submit,
  topBar,
  notice,
  onName,
  onSubmit,
}: RoutineNameFormProps) {
  const { palette } = useAppearance();
  const ready = name.trim() !== '' && submit.busy !== true;

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[chrome.fill, { backgroundColor: palette.card }]}
    >
      <KeyboardAvoidingView
        style={chrome.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={chrome.topBar}>{topBar}</View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {notice}
          <Text
            accessibilityRole="header"
            style={[type.largeTitle, styles.ask, { color: palette.label }]}
          >
            What do you want to call it?
          </Text>
          <TextInput
            accessibilityLabel="Routine name"
            value={name}
            maxLength={NAME_MAX}
            autoFocus
            returnKeyType={submit.icon === 'arrow' ? 'next' : 'done'}
            submitBehavior="submit"
            onChangeText={onName}
            onSubmitEditing={() => {
              if (ready) {
                onSubmit();
              }
            }}
            style={[
              type.largeTitle,
              styles.nameInput,
              { color: palette.label, borderBottomColor: palette.accent },
            ]}
          />
        </ScrollView>
        <View style={styles.footRow}>
          <ClayButton
            fit="round"
            label={submit.label}
            icon={submit.icon}
            busy={submit.busy ?? false}
            disabled={!ready}
            onPress={onSubmit}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The edit sheet's title: the routine's name with a pencil, opening the name step to rename it. */
export function RenameButton({ name, onPress }: { name: string; onPress: () => void }) {
  const { palette } = useAppearance();

  return (
    <GlassButton
      fit="capsule"
      diameter={SHEET_BUTTON_SIZE}
      depth="edge"
      label="Rename routine"
      accessibilityValue={{ text: name }}
      onPress={onPress}
    >
      <Text numberOfLines={1} style={[type.body, styles.renameLabel, { color: palette.label }]}>
        {name.trim() || 'Untitled'}
      </Text>
      <Svg width={14} height={14} viewBox="0 0 24 24" accessible={false}>
        <Path
          d="M4 20h4L19 9l-4-4L4 16z"
          fill="none"
          stroke={palette.secondary}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
    </GlassButton>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 6 },
  renameLabel: { flexShrink: 1, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotOn: { width: 22 },
  body: { paddingHorizontal: layout.screenMargin, paddingBottom: space.xxl },
  ask: { marginTop: 30, marginBottom: 22 },
  nameInput: {
    borderBottomWidth: 2,
    paddingHorizontal: 2,
    paddingTop: space.xs,
    paddingBottom: space.sm,
  },
  footRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: layout.screenMargin,
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
});
