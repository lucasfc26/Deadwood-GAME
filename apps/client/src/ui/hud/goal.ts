import type { ObjectiveState } from '@deadwood/protocol';
import { useEffect, useState } from 'react';
import { useMatch } from '../../state';
import { useServices } from '../services';

/** Interactable that the yellow arrow leads to: a mission, or whatever a crisis asks for. */
export function useGoal(): string | null {
  const { game } = useServices();
  const [goal, setGoal] = useState<string | null>(game.guide.value?.goal ?? null);
  useEffect(() => game.guide.subscribe((m) => setGoal(m?.goal ?? null)), [game]);
  return goal;
}
export const useErrand = (goal: string | null): ObjectiveState | undefined => useMatch((s) => s.self?.objectives.find((o) => o.kind === 'errand' && !o.done && o.at !== undefined && o.at.itemId === goal));
