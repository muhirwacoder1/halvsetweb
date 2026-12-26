import AsyncStorage from '@react-native-async-storage/async-storage';
import { persistedState, restoreState, type State } from './model';
const KEY = 'zono.local.v1';
let queue: Promise<void> = Promise.resolve();
export async function loadState() { return restoreState(await AsyncStorage.getItem(KEY)); }
// Serialize writes so an older asynchronous save cannot replace a newer conversation.
export function saveState(state: State): Promise<void> {
  const value = persistedState(state);
  const next = queue.catch(() => {}).then(() => AsyncStorage.setItem(KEY, value));
  queue = next;
  return next;
}
