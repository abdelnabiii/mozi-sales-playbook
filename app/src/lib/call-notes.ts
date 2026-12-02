// The six lines of the call note (playbook chapter 06, "The six-line note"), in order.
// Shared by <CallNoteForm> and by any server page that lists notes.
export const CALL_NOTE_LINES = [
  { name: 'situation', label: 'Situation' },
  { name: 'goal', label: 'Goal' },
  { name: 'obstacle', label: 'Obstacle' },
  { name: 'objections', label: 'Objections' },
  { name: 'approach', label: 'Approach' },
  { name: 'next_step', label: 'Next step' },
] as const;
export type CallNoteLine = (typeof CALL_NOTE_LINES)[number]['name'];
export type CallNoteValues = Partial<Record<CallNoteLine, string | null>>;
