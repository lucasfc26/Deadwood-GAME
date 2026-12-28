import type { CreateGameView } from '../contracts';
import { DeadwoodView } from './view';

export const createGameView: CreateGameView = (parent, deps) => new DeadwoodView(parent, deps);
