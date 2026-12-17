import { LinkRow, RowCard } from '../../components/LinkRow.tsx';

type StartWorkoutRowProps = {
  starting: boolean;
  disabled: boolean;
  onStart: () => void;
};

// Deliberately its own row under Next day, not under Other routines as the mock has it.
export function StartWorkoutRow({ starting, disabled, onStart }: StartWorkoutRowProps) {
  return (
    <RowCard>
      <LinkRow
        title="Start workout"
        accessibilityLabel="Start workout"
        tone="accent"
        disabled={disabled}
        busy={starting}
        onPress={onStart}
      />
    </RowCard>
  );
}
