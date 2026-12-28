import { VocabDay } from '../types';
import { VOCAB_A1_DAYS } from './vocabA1';
import { VOCAB_A2_DAYS } from './vocabA2';
import { VOCAB_B1_DAYS } from './vocabB1';

export { VOCAB_A1_DAYS } from './vocabA1';
export { VOCAB_A2_DAYS } from './vocabA2';
export { VOCAB_B1_DAYS } from './vocabB1';

// Combined course catalog loaded dynamically by Path, Vocab, and Speak views
export const VOCAB_DAYS: VocabDay[] = [
  ...VOCAB_A1_DAYS,
  ...VOCAB_A2_DAYS,
  ...VOCAB_B1_DAYS,
];
